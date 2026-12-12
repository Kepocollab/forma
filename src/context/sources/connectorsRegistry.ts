/**
 * Read-only extension contract for future external source connectors.
 * Zero OAuth flows and zero network calls live here; refresh is always explicit and manual.
 */

export type ExternalConnectorId = "calendar" | "drive" | "gmail" | "notion";

export interface ExternalConnectorItem {
  id: string;
  connectorId: ExternalConnectorId;
  title: string;
  updatedAt: number;
  subtitle?: string;
}

export interface ExternalConnectorPreview {
  itemId: string;
  title: string;
  excerptText: string;
  fetchedAt: number;
  sourceUrl?: string;
}

export interface ExternalSourceConnector {
  readonly id: ExternalConnectorId;
  readonly label: string;
  readonly description: string;
  readonly scopes: readonly string[];
  readonly readOnly: true;
  listItems(query?: string): Promise<ExternalConnectorItem[]>;
  previewItem(itemId: string): Promise<ExternalConnectorPreview>;
  /** Explicit manual refresh only — never polled in the background. */
  refreshItem(itemId: string): Promise<ExternalConnectorPreview>;
  revoke(): Promise<void>;
}

export interface ExternalConnectorDescriptor {
  readonly id: ExternalConnectorId;
  readonly label: string;
  readonly description: string;
  readonly scopes: readonly string[];
  readonly status: "planned";
  readonly readOnly: true;
}

export const FUTURE_CONNECTORS: readonly ExternalConnectorDescriptor[] = [
  {
    id: "calendar",
    label: "Calendrier",
    description: "Lire un jalon ou créneau sélectionné sans synchroniser tout l’agenda.",
    scopes: ["calendar.events.readonly"],
    status: "planned",
    readOnly: true,
  },
  {
    id: "drive",
    label: "Drive",
    description: "Importer un document choisi manuellement par extrait.",
    scopes: ["drive.file.readonly"],
    status: "planned",
    readOnly: true,
  },
  {
    id: "gmail",
    label: "Gmail",
    description: "Citer un message précis choisi par l’utilisateur, sans lecture globale de la boîte.",
    scopes: ["gmail.readonly.selected"],
    status: "planned",
    readOnly: true,
  },
  {
    id: "notion",
    label: "Notion",
    description: "Capturer un instantané en lecture seule d’une page sélectionnée.",
    scopes: ["notion.pages.readonly"],
    status: "planned",
    readOnly: true,
  },
] as const;
