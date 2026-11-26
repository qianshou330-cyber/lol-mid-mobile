import type { SkillSlot } from '../types/hero';

const FALLBACK_VERSION = '16.22.1';
const DDRAGON_BASE = 'https://ddragon.leagueoflegends.com';

interface ChampionSpellMap {
  Q: string;
  W: string;
  E: string;
  R: string;
  passive?: string;
}

class DataDragonServiceImpl {
  private version: string = FALLBACK_VERSION;
  private versionReady = false;
  private versionPromise: Promise<string> | null = null;
  private spellCache = new Map<string, ChampionSpellMap>();
  private spellPending = new Map<string, Promise<ChampionSpellMap | null>>();

  public getVersionSync(): string {
    return this.version;
  }

  public async ensureVersion(): Promise<string> {
    if (this.versionReady) return this.version;
    if (this.versionPromise) return this.versionPromise;

    this.versionPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3500);
        const res = await fetch(`${DDRAGON_BASE}/api/versions.json`, {
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (res.ok) {
          const list = (await res.json()) as string[];
          if (Array.isArray(list) && typeof list[0] === 'string' && list[0].length > 0) {
            this.version = list[0];
          }
        }
      } catch {
        // Silent fallback to FALLBACK_VERSION
      } finally {
        this.versionReady = true;
      }
      return this.version;
    })();

    return this.versionPromise;
  }

  public getChampionAvatarUrl(ddragonId: string): string {
    return `${DDRAGON_BASE}/cdn/${this.version}/img/champion/${ddragonId}.png`;
  }

  public getSpellIconUrl(spellFilename: string): string {
    return `${DDRAGON_BASE}/cdn/${this.version}/img/spell/${spellFilename}`;
  }

  public getItemIconUrl(itemId: string): string {
    return `${DDRAGON_BASE}/cdn/${this.version}/img/item/${itemId}.png`;
  }

  /**
   * Lazily hydrates exact Q/W/E/R spell icon filenames from Riot Data Dragon zh_CN JSON.
   * Never throws; returns null on offline/timeout so caller safely uses default filenames or SVG.
   */
  public async fetchChampionSpells(ddragonId: string): Promise<ChampionSpellMap | null> {
    const cached = this.spellCache.get(ddragonId);
    if (cached) return cached;

    const pending = this.spellPending.get(ddragonId);
    if (pending) return pending;

    const task = (async () => {
      try {
        const ver = await this.ensureVersion();
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 4000);
        const res = await fetch(
          `${DDRAGON_BASE}/cdn/${ver}/data/zh_CN/champion/${ddragonId}.json`,
          { signal: controller.signal },
        );
        window.clearTimeout(timer);
        if (!res.ok) return null;

        const json = await res.json();
        const champ = json?.data?.[ddragonId];
        if (!champ || !Array.isArray(champ.spells) || champ.spells.length < 4) {
          return null;
        }

        const map: ChampionSpellMap = {
          Q: champ.spells[0]?.image?.full ?? '',
          W: champ.spells[1]?.image?.full ?? '',
          E: champ.spells[2]?.image?.full ?? '',
          R: champ.spells[3]?.image?.full ?? '',
          passive: champ.passive?.image?.full,
        };
        this.spellCache.set(ddragonId, map);
        return map;
      } catch {
        return null;
      } finally {
        this.spellPending.delete(ddragonId);
      }
    })();

    this.spellPending.set(ddragonId, task);
    return task;
  }

  public getCachedSpellFilename(ddragonId: string, slot: SkillSlot): string | null {
    const entry = this.spellCache.get(ddragonId);
    if (!entry) return null;
    return entry[slot] || null;
  }
}

export const dataDragonService = new DataDragonServiceImpl();
