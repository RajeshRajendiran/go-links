export interface Link {
  slug: string;
  url: string;
  description?: string;
  createdAt: string; // ISO 8601
  hits: number;
}

export class SlugTakenError extends Error {
  constructor(public readonly slug: string) {
    super(`slug "${slug}" is already taken`);
    this.name = "SlugTakenError";
  }
}

/**
 * The store is the one seam a teammate would most likely replace (SQLite,
 * Postgres, DynamoDB...). Everything is async so a real backend drops in
 * without touching routes. Keep this interface small on purpose.
 */
export interface LinkStore {
  create(input: Omit<Link, "createdAt" | "hits">): Promise<Link>;
  get(slug: string): Promise<Link | undefined>;
  list(query?: string): Promise<Link[]>;
  delete(slug: string): Promise<boolean>;
  /** Atomically record a visit. Returns the link, or undefined if missing. */
  recordHit(slug: string): Promise<Link | undefined>;
}

export class InMemoryLinkStore implements LinkStore {
  private readonly links = new Map<string, Link>();

  async create(input: Omit<Link, "createdAt" | "hits">): Promise<Link> {
    if (this.links.has(input.slug)) {
      throw new SlugTakenError(input.slug);
    }
    const link: Link = {
      ...input,
      createdAt: new Date().toISOString(),
      hits: 0,
    };
    this.links.set(link.slug, link);
    return { ...link };
  }

  async get(slug: string): Promise<Link | undefined> {
    const link = this.links.get(slug);
    return link ? { ...link } : undefined;
  }

  async list(query?: string): Promise<Link[]> {
    const q = query?.toLowerCase();
    return [...this.links.values()]
      .filter(
        (l) =>
          !q ||
          l.slug.includes(q) ||
          l.url.toLowerCase().includes(q) ||
          (l.description?.toLowerCase().includes(q) ?? false),
      )
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((l) => ({ ...l }));
  }

  async delete(slug: string): Promise<boolean> {
    return this.links.delete(slug);
  }

  async recordHit(slug: string): Promise<Link | undefined> {
    const link = this.links.get(slug);
    if (!link) return undefined;
    link.hits += 1;
    return { ...link };
  }
}
