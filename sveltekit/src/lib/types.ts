// src/lib/types.ts
// Canonical TypeScript types derived from Raksara metadata JSON shapes.
// Keep in sync with scripts/schemas.js.

export interface FrontmatterNav {
  title?: string;
  link?: string;
  href?: string;
}

export type FrontmatterNavValue =
  | FrontmatterNav
  | FrontmatterNav[];

export interface Post {
  title: string;
  slug: string;
  path: string;
  section: 'blog';
  date: string;

  updated?: string;
  modified?: string;
  schema_type?: 'BlogPosting' | 'TechArticle';

  tags?: string[];
  category?: string;
  summary?: string;
  cover?: string;
  dir?: string;
  series?: string;
  chapter?: string | number;
  order?: number;
  type?: 'poem' | 'novel' | 'chapters' | 'comic' | string;
  author?: string;
  readingMode?: boolean;
  comments_enabled?: boolean;
  status?: 'draft' | 'ongoing' | 'completed';
  published?: boolean;
  visibility?: 'public' | 'draft' | 'private';
  next_page?: FrontmatterNavValue;
  previous_page?: FrontmatterNavValue;
  ogImage?: {
    landscape: string;
    portrait: string;
  };
}

export interface PortfolioItem {
  title: string;
  slug: string;
  path: string;
  section: 'portfolio';
  date: string;
  tags?: string[];
  category?: string;
  summary?: string;
  cover?: string;
  github?: string;
  demo?: string;
  status?: 'draft' | 'ongoing' | 'completed';
  published?: boolean;
  visibility?: 'public' | 'draft' | 'private';
  featured?: boolean;
  ogImage?: { landscape: string; portrait: string };
}

export interface HomePageSectionItem {
  title?: string;
  label?: string;
  href?: string;
  description?: string;
  tags?: string[];
  icon?: string;
}

export interface HomePageSection {
  type: 'cards' | 'projects' | 'blog' | 'thoughts' | 'links' | 'gallery' | 'text';
  id?: string;
  title?: string;
  enabled?: boolean;
  description?: string;
  limit?: number;
  featuredOnly?: boolean;
  categories?: string[];
  body?: string;
  items?: HomePageSectionItem[];
}

export type DotFieldDensityPreset = 'low' | 'medium' | 'high' | 'ultra';
export type DotFieldDensity = DotFieldDensityPreset | number;
export type DotFieldQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface DotFieldImageConfig {
  src: string;
  /** Optional sort order for this image in the morph cycle. */
  index?: number;
  /** Optional dot-grid density preset or cell spacing in px (3.5..14). */
  density?: DotFieldDensity;
  /** Optional sampling and facial-detail quality preset. */
  quality?: DotFieldQuality;
}

export interface DotFieldConfig {
  /** Starting image index in the morph sequence (0-based, wraps around). */
  index?: number;
  /** Default dot-grid density preset or cell spacing in px (3.5..14). */
  density?: DotFieldDensity;
  /** Default sampling and facial-detail quality preset. */
  quality?: DotFieldQuality;
}

export interface HomePageConfig {
  seo?: {
    title?: string;
    description?: string;
    keywords?: string[];
  };
  hero?: {
    /** Ordered dot-field images. Empty/missing/unusable entries fall back to a globe. */
    images?: Array<string | DotFieldImageConfig>;
    /** Optional dot-field presentation settings (snake_case for YAML). */
    dot_field?: DotFieldConfig;
    /** Optional camelCase alias for dot_field. */
    dotField?: DotFieldConfig;
    eyebrow?: string;
    title?: string;
    subtitle?: string;
    description?: string;
    /** Direct links to the work mentioned in the introduction. */
    links?: Array<{ label: string; href: string }>;
    actions?: Array<{
      label: string;
      href: string;
      variant?: 'primary' | 'secondary' | 'ghost';
    }>;
  };
  sections?: HomePageSection[];
}

export interface GalleryImage {
  src: string;
  alt?: string;
  caption?: string;
}

export interface GalleryItem {
  title: string;
  slug: string;
  path: string;
  section: 'gallery';
  date: string;
  image?: string;
  images?: GalleryImage[];
  caption?: string;
  description?: string;
  tags?: string[];
  category?: string;
  ogImage?: { landscape: string; portrait: string };
}

export interface Thought {
  title: string;
  slug: string;
  path: string;
  section: 'thoughts';
  date: string;
  body?: string;
  tags?: string[];
  ogImage?: { landscape: string; portrait: string };
}

export interface Page {
  title: string;
  slug: string;
  path: string;
  section: 'pages';
  date?: string;
  summary?: string;
  description?: string;

  cover?: string;
  avatar?: string;
  role?: string;
  location?: string;
  github?: string;
  linkedin?: string;
  medium?: string;
  email?: string;
  metadata?: Array<
    string | {
      label?: string;
      value?: string;
      url?: string;
    }
  >;
  ogImage?: {
    landscape: string;
    portrait: string;
  };
}

export interface DocEntry {
  title: string;
  slug: string;
  path: string;
  section: string;
  summary?: string;
  description?: string;
  icon?: string;
  status?: string;
}

export interface GiscusConfig {
  repo: string;
  repoId: string;
  category: string;
  categoryId: string;
}

export interface CommentsConfig extends GiscusConfig {
  enabled: boolean;
  /** Which section routes show comments by default: 'blog' | 'portfolio' etc. */
  pages?: string[];
}

export interface SiteConfig {
  title: string;
  /** Optional public companion, enabled unless explicitly disabled. */
  aksa?: { enabled?: boolean };
  description?: string;
  url?: string;
  site_url?: string;
  author?: string;
  accent?: string;
  /** Gradient stop 1 (CSS colour) */
  gradient_1?: string;
  /** Gradient stop 2 */
  gradient_2?: string;
  /** Gradient stop 3 */
  gradient_3?: string;
  logo?: string;
  favicon?: string;
  /** Google Font family name, e.g. "Inter" */
  font?: string;
  hero_title?: string;
  hero_subtitle?: string;
  nav?: Array<{ label: string; href: string }>;
  /** Terms per page on /tags/ and /categories/. Positive integer; defaults to 30. */
  taxonomy_page_size?: number;
  /** Explicit opt-in for prerendered, indexable tag archives. Omitted means none. */
  taxonomy?: { highlighted_tags?: string[]; highlighted_categories?: string[] };
  /** Curated category-page descriptions, separate from tag topic names. */
  category_topics?: Record<string, { title?: string; intro?: string; description?: string }>;
  /** Optional per-tag topic-page presentation configured by the content repository. */
  topics?: Record<string, {
    title?: string;
    intro?: string;
    description?: string;
  }>;
  /** Which editorial workflow statuses are withheld from public builds. */
  publication?: { hidden_statuses?: string[] };
  /** Legacy shorthand for account verification and ads.txt. Optional. */
  adsense?: string | string[] | Record<string, string>;
  /** Optional ad providers. Each provider must explicitly opt in. */
  advertising?: {
    adsense?: {
      enabled?: boolean;
      publisher_id?: string;
      publisher?: string;
      ads_txt?: string;
      load_strategy?: 'immediate' | 'interaction';
      allowed_paths?: string[];
      excluded_paths?: string[];
      allow_localhost?: boolean;
    };
    adcash?: object;
  };
  /** Google Search Console verification token(s). */
  google_site_verification?: string | string[];
  /** camelCase alias for google_site_verification. */
  googleSiteVerification?: string | string[];
  /** Giscus top-level (legacy / direct) */
  giscus?: GiscusConfig;
  /** Preferred: nested comments block with enabled flag and page list */
  comments?: CommentsConfig;
  social?: Record<string, string>;
  /** Color theme keyword (purple | blue | green …) used as fallback accent */
  color?: string;
  /** Per-section default OG images (paths relative to site root, or absolute URLs) */
  og_defaults?: {
    site?: string;
    blog?: string;
    portfolio?: string;
    profile?: string;
  };
  /** Control which AI crawlers are blocked in robots.txt.
   *  true (default) = built-in blocklist, false = none, string[] = custom list */
  block_ai_crawlers?: boolean | string[];
  /** Web manifest background_color (CSS hex). Defaults to #000000 if unset. */
  manifest_bg_color?: string;
}

export type TaxonomyKind = 'tag' | 'category';

export interface TaxonomyTerm {
  id: string;
  total: number;
  pages: number;
}

export interface TaxonomyIndex {
  version: 1;
  pageSize: number;
  tags: Record<string, TaxonomyTerm>;
  categories: Record<string, TaxonomyTerm>;
}

export interface TaxonomyArchivePage {
  kind: TaxonomyKind;
  term: string;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  posts: Post[];
  portfolio: PortfolioItem[];
  thoughts: Thought[];
  gallery: GalleryItem[];
  imageManifest: ImageManifest;
}

export interface BlogDirEntry {
  subdirs: string[];
  posts: Post[];
}

export type BlogDirs = Record<string, BlogDirEntry>;

export interface ImageVariant {
  width: number;
  path: string;
}

export interface ImageManifestEntry {
  width: number;
  height: number;
  lqip?: string;
  variants: ImageVariant[];
}

export type ImageManifest = Record<string, ImageManifestEntry>;

export interface HomeBundle {
  posts: Post[];
  thoughts?: Thought[];
  portfolio?: PortfolioItem[];
  gallery?: GalleryItem[];
  config?: SiteConfig;
  profile?: Page | null;
  imageManifest?: ImageManifest;
}

export interface SearchResult {
  id: string;
  title: string;
  slug: string;
  section: string;
  category?: string;
  score: number;
  terms: string[];
}

export interface DocPage extends Page {
  icon?: string;
  status?: string;
  next_page?: Array<{ title: string; link: string }> | { title: string; link: string };
  previous_page?: Array<{ title: string; link: string }> | { title: string; link: string };
}
