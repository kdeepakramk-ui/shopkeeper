import type {
  OrganizationMember,
  OrganizationProfile,
  OrganizationRole,
} from "@shop-keeper/shared-types";
import { authenticatedFetch } from "./auth";

export type {
  OrganizationMember,
  OrganizationProfile,
  OrganizationRole,
} from "@shop-keeper/shared-types";

export async function listOrganizations(
  accessToken: string,
): Promise<OrganizationProfile[]> {
  const response = await authenticatedFetch("/api/organizations", accessToken);
  return (await response.json()) as OrganizationProfile[];
}

export async function createOrganization(
  accessToken: string,
  input: { name: string },
): Promise<OrganizationProfile> {
  const response = await authenticatedFetch("/api/organizations", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return (await response.json()) as OrganizationProfile;
}

export async function updateOrganization(
  accessToken: string,
  organizationId: string,
  input: Partial<
    Pick<
      OrganizationProfile,
      | "name"
      | "legalName"
      | "registrationNumber"
      | "industry"
      | "website"
      | "isDiscoverable"
    >
  >,
): Promise<OrganizationProfile> {
  const response = await authenticatedFetch(
    `/api/organizations/${organizationId}`,
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return (await response.json()) as OrganizationProfile;
}

export async function listOrganizationMembers(
  accessToken: string,
  organizationId: string,
): Promise<OrganizationMember[]> {
  const response = await authenticatedFetch(
    `/api/organizations/${organizationId}/members`,
    accessToken,
  );
  return (await response.json()) as OrganizationMember[];
}

export async function addOrganizationMember(
  accessToken: string,
  organizationId: string,
  input: { email: string; role: Exclude<OrganizationRole, "owner"> },
): Promise<OrganizationMember> {
  const response = await authenticatedFetch(
    `/api/organizations/${organizationId}/members`,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return (await response.json()) as OrganizationMember;
}

export async function updateOrganizationMemberRole(
  accessToken: string,
  organizationId: string,
  userId: string,
  role: Exclude<OrganizationRole, "owner">,
): Promise<OrganizationMember> {
  const response = await authenticatedFetch(
    `/api/organizations/${organizationId}/members/${userId}`,
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
  return (await response.json()) as OrganizationMember;
}

export async function removeOrganizationMember(
  accessToken: string,
  organizationId: string,
  userId: string,
): Promise<void> {
  await authenticatedFetch(
    `/api/organizations/${organizationId}/members/${userId}`,
    accessToken,
    { method: "DELETE" },
  );
}
