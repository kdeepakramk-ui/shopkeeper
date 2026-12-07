import type {
  BusinessConnection,
  BusinessDirectoryEntry,
  NetworkActivity,
  RelationshipType,
} from "@shop-keeper/shared-types";
import { authenticatedFetch } from "./auth";

export type {
  BusinessConnection,
  BusinessDirectoryEntry,
  NetworkActivity,
  RelationshipType,
} from "@shop-keeper/shared-types";

export async function discoverBusinesses(
  accessToken: string,
  query: string,
): Promise<BusinessDirectoryEntry[]> {
  const search = new URLSearchParams();
  if (query.trim()) {
    search.set("q", query.trim());
  }
  const searchQuery = search.toString();
  const response = await authenticatedFetch(
    `/api/network/discover${searchQuery ? `?${searchQuery}` : ""}`,
    accessToken,
  );
  return (await response.json()) as BusinessDirectoryEntry[];
}

export async function listConnections(
  accessToken: string,
  organizationId: string,
): Promise<BusinessConnection[]> {
  const response = await authenticatedFetch(
    `/api/network/organizations/${organizationId}/connections`,
    accessToken,
  );
  return (await response.json()) as BusinessConnection[];
}

export async function requestConnection(
  accessToken: string,
  organizationId: string,
  recipientOrganizationId: string,
  relationshipType: RelationshipType,
): Promise<BusinessConnection> {
  const response = await authenticatedFetch(
    `/api/network/organizations/${organizationId}/connections`,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipientOrganizationId, relationshipType }),
    },
  );
  return (await response.json()) as BusinessConnection;
}

export async function respondToConnection(
  accessToken: string,
  connectionId: string,
  action: "accept" | "decline",
): Promise<BusinessConnection> {
  const response = await authenticatedFetch(
    `/api/network/connections/${connectionId}/respond`,
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    },
  );
  return (await response.json()) as BusinessConnection;
}

export async function cancelConnection(
  accessToken: string,
  connectionId: string,
): Promise<BusinessConnection> {
  const response = await authenticatedFetch(
    `/api/network/connections/${connectionId}/cancel`,
    accessToken,
    { method: "POST" },
  );
  return (await response.json()) as BusinessConnection;
}

export async function disconnectBusiness(
  accessToken: string,
  connectionId: string,
): Promise<BusinessConnection> {
  const response = await authenticatedFetch(
    `/api/network/connections/${connectionId}/disconnect`,
    accessToken,
    { method: "POST" },
  );
  return (await response.json()) as BusinessConnection;
}

export async function listNetworkActivity(
  accessToken: string,
  organizationId: string,
): Promise<NetworkActivity[]> {
  const response = await authenticatedFetch(
    `/api/network/organizations/${organizationId}/activity`,
    accessToken,
  );
  return (await response.json()) as NetworkActivity[];
}

export async function postAnnouncement(
  accessToken: string,
  connectionId: string,
  content: string,
): Promise<NetworkActivity> {
  const response = await authenticatedFetch(
    `/api/network/connections/${connectionId}/announcements`,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  return (await response.json()) as NetworkActivity;
}
