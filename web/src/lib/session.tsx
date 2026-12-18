import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get } from './api';

export interface Assignment {
  id: string;
  role: string;
  scopeKind: string;
  scopeId: string | null;
  reviewerFocus: string | null;
  validTo: string | null;
}

export interface Session {
  user: { id: string; name: string; email: string; locale: string; avatarUrl: string | null } | null;
  roles?: string[];
  assignments?: Assignment[];
  permissions?: string[];
  panels?: { hq: boolean; centre: boolean };
  /** Owner: every head-office area, and any shop through shop view. */
  owner?: boolean;
  /** The shop the Owner has opened in shop view (they work there as its manager would). */
  shopView?: { id: string; code: string; name: string; town: string } | null;
  mfa?: { offered?: boolean; enabled: boolean; verified: boolean; enrolmentRequired: boolean };
  demo: boolean;
  demoAccounts?: { email: string; name: string; role: string; roles: string[]; avatarUrl: string | null }[];
  demoPassword?: string | null;
}

export function useSession() {
  return useQuery({ queryKey: ['session'], queryFn: () => get<Session>('/api/auth/session'), staleTime: 60_000 });
}

export function useCan() {
  const { data } = useSession();
  return (permission: string) => !!data?.permissions?.includes(permission);
}

export function useRefreshSession() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['session'] });
}

export interface Meta {
  regions: { id: string; code: string; name: string }[];
  brands: { id: string; code: string; name: string }[];
  checklistTemplates: { id: string; name: string; dealModel: string; active: boolean }[];
  people: { id: string; name: string; roles: string[]; avatarUrl: string | null }[];
  timeZone: string;
  currency: string;
}

export function useMeta(enabled = true) {
  return useQuery({ queryKey: ['meta'], queryFn: () => get<Meta>('/api/meta'), staleTime: 5 * 60_000, enabled });
}

/**
 * The photo to show for a person: an explicit address wins; otherwise the signed-in person's own
 * photo, or a colleague's from the people list (matched by id, or by name where only a name is known).
 * Returns null when there is no photo, so initials are shown.
 */
export function useAvatarSrc(userId?: string, name?: string, src?: string | null): string | null {
  const { data: s } = useSession();
  const { data: meta } = useMeta(!!s?.user && !!s?.panels?.hq);
  if (src !== undefined) return src;
  const me = s?.user;
  if (me && (userId ? userId === me.id : name === me.name)) return me.avatarUrl ?? null;
  const person = meta?.people.find((p) => (userId ? p.id === userId : p.name === name));
  return person?.avatarUrl ?? null;
}

/** Refreshes everything that shows people's photos after one changes. */
export function useRefreshPeople() {
  const qc = useQueryClient();
  return () => Promise.all(['session', 'meta', 'admin-users'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
