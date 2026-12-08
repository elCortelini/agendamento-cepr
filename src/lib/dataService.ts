import { Resource, Booking, Block, DEFAULT_PERIODS } from './types';
import { auth } from './firebase';

const FIREBASE_BASE_URL = 'https://agendamento-cepr-default-rtdb.firebaseio.com';

const INITIAL_RESOURCES: Resource[] = [
  {
    id: 'res-lab-inf',
    name: 'Laboratório de Informática',
    type: 'room',
    totalQuantity: 1,
    description: 'Laboratório principal equipado com 30 computadores.',
    active: true,
  },
  {
    id: 'res-lousa-1',
    name: 'TV Lousa Digital B',
    type: 'equipment',
    totalQuantity: 1,
    description: 'Lousa digital interativa 1.',
    active: true,
  },
  {
    id: 'res-lousa-2',
    name: 'TV Lousa Digital A',
    type: 'equipment',
    totalQuantity: 1,
    description: 'Lousa digital interativa 2.',
    active: true,
  },
  {
    id: 'res-biblioteca',
    name: 'Espaço da Biblioteca',
    type: 'room',
    totalQuantity: 1,
    description: 'Espaço da biblioteca para leitura e atividades.',
    active: true,
  },
];

let lastSyncStatus: { ok: boolean; error?: string } = { ok: true };

// Helper to parse Firebase array/object with deduplication by id
function parseFirebaseData<T extends { id?: string }>(data: any): T[] {
  if (!data) return [];
  const rawList = Array.isArray(data) ? data.filter(Boolean) : (Object.values(data).filter(Boolean) as T[]);
  const byId = new Map<string, T>();
  for (const item of rawList) {
    if (item && typeof item === 'object' && item.id) {
      byId.set(item.id, item);
    }
  }
  return byId.size > 0 ? Array.from(byId.values()) : rawList;
}

async function getAuthParam(): Promise<string> {
  try {
    if (auth && auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) return `?auth=${token}`;
    }
  } catch (e) {}
  return '';
}

export const DataService = {
  getSyncStatus() {
    return lastSyncStatus;
  },

  // Sync Cloud Data from Firebase to local cache
  async syncCloudData(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!auth || !auth.currentUser) return;

    try {
      const authQuery = await getAuthParam();
      const delimiter = authQuery ? '&' : '?';

      const handleAuthError = (status: number) => {
        if (status === 401 || status === 403) {
          lastSyncStatus = {
            ok: false,
            error:
              'Sessão expirada ou sem permissão no banco Firebase (HTTP 401/403). Faça login novamente com sua conta Google.',
          };
          return true;
        }
        return false;
      };

      // Fetch Bookings from Firebase Cloud DB
      const resBookings = await fetch(`${FIREBASE_BASE_URL}/bookings.json${authQuery}${delimiter}cb=${Date.now()}`);
      if (resBookings.ok) {
        const rawBookings = await resBookings.json();
        const cloudBookings = parseFirebaseData<Booking>(rawBookings);
        localStorage.setItem('cepr_bookings_cloud', JSON.stringify(cloudBookings));
        lastSyncStatus = { ok: true };
      } else {
        handleAuthError(resBookings.status);
      }

      // Fetch Blocks from Firebase Cloud DB
      const resBlocks = await fetch(`${FIREBASE_BASE_URL}/blocks.json${authQuery}${delimiter}cb=${Date.now()}`);
      if (resBlocks.ok) {
        const rawBlocks = await resBlocks.json();
        const cloudBlocks = parseFirebaseData<Block>(rawBlocks);
        localStorage.setItem('cepr_blocks_cloud', JSON.stringify(cloudBlocks));
      } else {
        handleAuthError(resBlocks.status);
      }

      // Fetch Resources from Firebase Cloud DB
      const resResources = await fetch(`${FIREBASE_BASE_URL}/resources.json${authQuery}${delimiter}cb=${Date.now()}`);
      if (resResources.ok) {
        const rawResources = await resResources.json();
        const cloudResources = parseFirebaseData<Resource>(rawResources);
        if (cloudResources.length > 0) {
          localStorage.setItem('cepr_resources_cloud', JSON.stringify(cloudResources));
        } else {
          localStorage.setItem('cepr_resources_cloud', JSON.stringify(INITIAL_RESOURCES));
        }
      } else {
        handleAuthError(resResources.status);
      }
    } catch (e: any) {
      console.warn('Firebase sync warning:', e);
      lastSyncStatus = { ok: false, error: e.message || 'Erro de conexão com o banco na nuvem.' };
    }
  },

  getResources(): Resource[] {
    if (typeof window === 'undefined') return INITIAL_RESOURCES;
    try {
      const saved = localStorage.getItem('cepr_resources_cloud');
      if (saved) return JSON.parse(saved);
      localStorage.setItem('cepr_resources_cloud', JSON.stringify(INITIAL_RESOURCES));
    } catch (e) {}
    return INITIAL_RESOURCES;
  },

  async saveResource(resourceData: Omit<Resource, 'id' | 'active'> & { id?: string; active?: boolean }): Promise<Resource> {
    const resources = this.getResources();
    const newRes: Resource = {
      id: resourceData.id || `res-${Date.now()}`,
      name: resourceData.name,
      type: resourceData.type,
      totalQuantity: resourceData.totalQuantity || 1,
      description: resourceData.description || '',
      active: resourceData.active !== undefined ? resourceData.active : true,
    };

    const existingIndex = resources.findIndex((r) => r.id === newRes.id);
    if (existingIndex !== -1) {
      resources[existingIndex] = newRes;
    } else {
      resources.push(newRes);
    }

    const authQuery = await getAuthParam();
    const res = await fetch(`${FIREBASE_BASE_URL}/resources/${newRes.id}.json${authQuery}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newRes),
    });

    if (!res.ok) {
      throw new Error(`Erro ao salvar recurso no Firebase (HTTP ${res.status}). Verifique suas permissões de administrador.`);
    }

    localStorage.setItem('cepr_resources_cloud', JSON.stringify(resources));
    return newRes;
  },

  async deleteResource(id: string): Promise<void> {
    const resources = this.getResources().filter((r) => r.id !== id);
    const authQuery = await getAuthParam();
    const res = await fetch(`${FIREBASE_BASE_URL}/resources/${id}.json${authQuery}`, { method: 'DELETE' });

    if (!res.ok) {
      throw new Error(`Erro ao excluir recurso no Firebase (HTTP ${res.status}). Verifique suas permissões de administrador.`);
    }

    localStorage.setItem('cepr_resources_cloud', JSON.stringify(resources));
  },

  getBookings(date?: string, email?: string): Booking[] {
    if (typeof window === 'undefined') return [];
    let bookings: Booking[] = [];
    try {
      const saved = localStorage.getItem('cepr_bookings_cloud');
      if (saved) {
        bookings = JSON.parse(saved);
      }
    } catch (e) {}

    if (date) {
      bookings = bookings.filter((b) => b.date === date);
    }
    if (email) {
      bookings = bookings.filter((b) => b.professorEmail.toLowerCase() === email.toLowerCase());
    }
    return bookings;
  },

  async saveBooking(
    booking: Omit<Booking, 'id' | 'createdAt' | 'status'> & {
      id?: string;
      createdAt?: string;
      status?: 'active' | 'completed' | 'cancelled';
    }
  ): Promise<Booking> {
    const bookings = this.getBookings();
    const newBooking: Booking = {
      ...booking,
      id: booking.id || `book-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      status: booking.status || 'active',
      createdAt: booking.createdAt || new Date().toISOString(),
    };

    const existingIdx = bookings.findIndex((b) => b.id === newBooking.id);
    if (existingIdx !== -1) {
      bookings[existingIdx] = newBooking;
    } else {
      bookings.push(newBooking);
    }

    try {
      const authQuery = await getAuthParam();
      const res = await fetch(`${FIREBASE_BASE_URL}/bookings/${newBooking.id}.json${authQuery}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newBooking),
      });

      if (!res.ok) {
        throw new Error(`Erro de escrita no banco Firebase (HTTP ${res.status}). Verifique suas permissões.`);
      }

      localStorage.setItem('cepr_bookings_cloud', JSON.stringify(bookings));
    } catch (e: any) {
      console.error('Error saving booking to cloud:', e);
      throw e;
    }
    return newBooking;
  },

  async deleteBooking(id: string): Promise<void> {
    const bookings = this.getBookings().filter((b) => b.id !== id);
    const authQuery = await getAuthParam();
    const res = await fetch(`${FIREBASE_BASE_URL}/bookings/${id}.json${authQuery}`, { method: 'DELETE' });

    if (!res.ok) {
      throw new Error(`Erro ao excluir reserva no banco Firebase (HTTP ${res.status}). Verifique suas permissões.`);
    }

    localStorage.setItem('cepr_bookings_cloud', JSON.stringify(bookings));
  },

  getBlocks(date?: string): Block[] {
    if (typeof window === 'undefined') return [];
    let blocks: Block[] = [];
    try {
      const saved = localStorage.getItem('cepr_blocks_cloud');
      if (saved) {
        blocks = JSON.parse(saved);
      }
    } catch (e) {}

    if (date) {
      blocks = blocks.filter((b) => b.date === date);
    }
    return blocks;
  },

  async saveBlock(block: Omit<Block, 'id' | 'createdAt'>): Promise<Block> {
    const blocks = this.getBlocks();
    const newBlock: Block = {
      id: `blk-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      ...block,
      createdAt: new Date().toISOString(),
    };

    blocks.push(newBlock);
    const authQuery = await getAuthParam();
    const res = await fetch(`${FIREBASE_BASE_URL}/blocks/${newBlock.id}.json${authQuery}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newBlock),
    });

    if (!res.ok) {
      throw new Error(`Erro ao criar bloqueio no Firebase (HTTP ${res.status}). Verifique suas permissões de administrador.`);
    }

    localStorage.setItem('cepr_blocks_cloud', JSON.stringify(blocks));
    return newBlock;
  },

  async deleteBlock(id: string): Promise<void> {
    const blocks = this.getBlocks().filter((b) => b.id !== id);
    const authQuery = await getAuthParam();
    const res = await fetch(`${FIREBASE_BASE_URL}/blocks/${id}.json${authQuery}`, { method: 'DELETE' });

    if (!res.ok) {
      throw new Error(`Erro ao remover bloqueio no Firebase (HTTP ${res.status}). Verifique suas permissões de administrador.`);
    }

    localStorage.setItem('cepr_blocks_cloud', JSON.stringify(blocks));
  },

  async splitAndRemovePeriodFromBlock(blockId: string, periodIdToUnblock: string): Promise<void> {
    const blocks = this.getBlocks();
    const blockIndex = blocks.findIndex((b) => b.id === blockId);
    if (blockIndex === -1) return;

    const block = blocks[blockIndex];

    // Determina quais períodos faziam parte deste bloqueio
    let coveredPeriods = DEFAULT_PERIODS;
    if (block.periodId === 'matutino') {
      coveredPeriods = DEFAULT_PERIODS.filter((p) => p.shift === 'matutino');
    } else if (block.periodId === 'vespertino') {
      coveredPeriods = DEFAULT_PERIODS.filter((p) => p.shift === 'vespertino');
    } else if (block.periodId !== 'all_day') {
      coveredPeriods = DEFAULT_PERIODS.filter((p) => p.id === block.periodId);
    }

    // Filtra removendo apenas a aula que o usuário deseja desbloquear
    const remainingPeriods = coveredPeriods.filter((p) => p.id !== periodIdToUnblock);

    // Se não sobrar nenhum período, apenas exclui o bloqueio por completo
    if (remainingPeriods.length === 0) {
      await this.deleteBlock(blockId);
      return;
    }

    // Cria novos bloqueios individuais para os períodos restantes
    const newBlocks: Block[] = remainingPeriods.map((p, idx) => ({
      id: `blk-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 5)}`,
      resourceId: block.resourceId,
      resourceName: block.resourceName,
      date: block.date,
      periodId: p.id,
      reason: block.reason,
      createdBy: block.createdBy || 'admin',
      createdAt: new Date().toISOString(),
    }));

    // Atualiza o cache local
    const updatedBlocks = [
      ...blocks.slice(0, blockIndex),
      ...blocks.slice(blockIndex + 1),
      ...newBlocks,
    ];

    try {
      const authQuery = await getAuthParam();

      // Atualização atômica no Firebase Realtime DB via PATCH:
      // O ID do bloco antigo com valor null é deletado; os novos IDs individuais são salvos
      const patchPayload: Record<string, any> = {
        [blockId]: null,
      };
      for (const nb of newBlocks) {
        patchPayload[nb.id] = nb;
      }

      const res = await fetch(`${FIREBASE_BASE_URL}/blocks.json${authQuery}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchPayload),
      });

      if (!res.ok) {
        throw new Error(`Erro ao desbloquear aula no Firebase (HTTP ${res.status}). Verifique suas permissões de administrador.`);
      }

      localStorage.setItem('cepr_blocks_cloud', JSON.stringify(updatedBlocks));
    } catch (e) {
      console.error('Error splitting block:', e);
      throw e;
    }
  },
};
