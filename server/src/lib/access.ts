import { eq, inArray, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import {
  canSeeTerms,
  roleHas,
  visibleDocClasses,
  type DocClass,
  type Permission,
  type ReviewerFocus,
  type Role,
  type ScopeKind,
} from '@oto/shared';
import { deals } from '../db/schema.js';
import { forbidden } from './errors.js';

export interface ActiveAssignment {
  id: string;
  role: Role;
  scopeKind: ScopeKind;
  scopeId: string | null;
  reviewerFocus: ReviewerFocus | null;
  validTo: string | null;
  /** Owner's shop view: a pass that lives only in this session, never stored as a role. */
  shopView?: true;
}

export interface Actor {
  userId: string;
  name: string;
  email: string;
  locale: string;
  sessionId: string;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  activeLocationId: string | null;
  /** The shop an Owner has opened in shop view (null otherwise). */
  shopViewLocationId: string | null;
  assignments: ActiveAssignment[];
  ip: string | null;
  requestId: string;
}

export interface DealScopeRef {
  id: string;
  regionId: string | null;
  ownerId: string | null;
}

/** The Owner role is always network-wide. */
export function isOwner(actor: { assignments: ActiveAssignment[] }): boolean {
  return actor.assignments.some((a) => a.role === 'owner' && a.scopeKind === 'all' && !a.shopView);
}

/**
 * Shop view: an Owner who opens a shop works there exactly as its manager does (same screens, same rules), for this
 * session only. Everything they do is recorded under their own name; the shop's staff list and notifications are
 * unchanged because nothing is stored as a role.
 */
export const SHOP_VIEW_ROLE = 'centre_manager' as const;

export function withShopView(assignments: ActiveAssignment[], shopViewLocationId: string | null): ActiveAssignment[] {
  if (!shopViewLocationId || !isOwner({ assignments })) return assignments;
  return [
    ...assignments,
    { id: `shop-view:${shopViewLocationId}`, role: SHOP_VIEW_ROLE, scopeKind: 'location', scopeId: shopViewLocationId, reviewerFocus: null, validTo: null, shopView: true },
  ];
}

/** True when any active assignment grants the permission, whatever its scope. */
export function hasPermission(actor: Actor, permission: Permission): boolean {
  return actor.assignments.some((a) => roleHas(a.role, permission));
}

export function requirePermission(actor: Actor, permission: Permission): void {
  if (!hasPermission(actor, permission)) throw forbidden();
}

/** Permissions that only make sense network-wide (settings, users) need an "all" scope. */
export function hasGlobalPermission(actor: Actor, permission: Permission): boolean {
  return actor.assignments.some((a) => a.scopeKind === 'all' && roleHas(a.role, permission));
}

export function requireGlobalPermission(actor: Actor, permission: Permission): void {
  if (!hasGlobalPermission(actor, permission)) throw forbidden();
}

function assignmentCoversDeal(a: ActiveAssignment, deal: DealScopeRef): boolean {
  switch (a.scopeKind) {
    case 'all':
      return true;
    case 'region':
      return a.scopeId !== null && a.scopeId === deal.regionId;
    case 'deal':
      return a.scopeId === deal.id;
    case 'location':
    default:
      return false;
  }
}

/** The assignments that apply to one deal. A deal manager always covers the deals they own. */
export function dealAssignments(actor: Actor, deal: DealScopeRef): ActiveAssignment[] {
  return actor.assignments.filter(
    (a) => assignmentCoversDeal(a, deal) || (a.role === 'deal_manager' && deal.ownerId === actor.userId),
  );
}

export function canOnDeal(actor: Actor, deal: DealScopeRef, permission: Permission): boolean {
  return dealAssignments(actor, deal).some((a) => roleHas(a.role, permission));
}

export function requireOnDeal(actor: Actor, deal: DealScopeRef, permission: Permission): void {
  if (!canOnDeal(actor, deal, permission)) throw forbidden();
}

/** Restricted-file visibility for one deal (brief section 1: restricted HQ deal file). */
export function dealVisibility(actor: Actor, deal: DealScopeRef): { docClasses: Set<DocClass>; terms: boolean } {
  const covering = dealAssignments(actor, deal).filter((a) => roleHas(a.role, 'deal.view'));
  const docClasses = new Set<DocClass>();
  let terms = false;
  for (const a of covering) {
    const restricted = roleHas(a.role, 'deal.restricted_view');
    for (const c of visibleDocClasses(a.role, a.reviewerFocus)) {
      if (c === 'general' || restricted) docClasses.add(c);
    }
    if (restricted && canSeeTerms(a.role, a.reviewerFocus)) terms = true;
  }
  return { docClasses, terms };
}

/**
 * SQL condition limiting a deals query to what the actor may see with a permission.
 * The same rule is used by lists, the board, search, exports and the API (brief section 1).
 */
export function dealScopeCondition(actor: Actor, permission: Permission = 'deal.view'): SQL {
  const relevant = actor.assignments.filter((a) => roleHas(a.role, permission));
  if (relevant.length === 0) return sql`false`;
  if (relevant.some((a) => a.scopeKind === 'all')) return sql`true`;
  const regionIds = relevant.filter((a) => a.scopeKind === 'region' && a.scopeId).map((a) => a.scopeId!);
  const dealIds = relevant.filter((a) => a.scopeKind === 'deal' && a.scopeId).map((a) => a.scopeId!);
  const parts: SQL[] = [];
  if (regionIds.length) parts.push(inArray(deals.regionId, regionIds));
  if (dealIds.length) parts.push(inArray(deals.id, dealIds));
  if (relevant.some((a) => a.role === 'deal_manager')) parts.push(eq(deals.ownerId, actor.userId));
  if (parts.length === 0) return sql`false`;
  return or(...parts)!;
}

/** Roles the actor holds right now, de-duplicated. */
export function actorRoles(actor: Actor): Role[] {
  return [...new Set(actor.assignments.map((a) => a.role))];
}

// ---------------------------------------------------------------------------
// Shops (locations)

export interface LocationScopeRef {
  id: string;
  regionId: string | null;
}

function assignmentCoversLocation(a: ActiveAssignment, loc: LocationScopeRef): boolean {
  switch (a.scopeKind) {
    case 'all':
      return true;
    case 'region':
      return a.scopeId !== null && a.scopeId === loc.regionId;
    case 'location':
      return a.scopeId === loc.id;
    default:
      return false;
  }
}

export function canOnLocation(actor: Actor, loc: LocationScopeRef, permission: Permission): boolean {
  return actor.assignments.some((a) => assignmentCoversLocation(a, loc) && roleHas(a.role, permission));
}

export function requireOnLocation(actor: Actor, loc: LocationScopeRef, permission: Permission): void {
  if (!canOnLocation(actor, loc, permission)) throw forbidden();
}

/** SQL condition limiting a locations query to the shops the actor covers with a permission. */
export function locationScopeCondition(actor: Actor, permission: Permission, table: { id: AnyColumn; regionId: AnyColumn }): SQL {
  const relevant = actor.assignments.filter((a) => roleHas(a.role, permission));
  if (relevant.length === 0) return sql`false`;
  if (relevant.some((a) => a.scopeKind === 'all')) return sql`true`;
  const regionIds = relevant.filter((a) => a.scopeKind === 'region' && a.scopeId).map((a) => a.scopeId!);
  const locationIds = relevant.filter((a) => a.scopeKind === 'location' && a.scopeId).map((a) => a.scopeId!);
  const parts: SQL[] = [];
  if (regionIds.length) parts.push(inArray(table.regionId, regionIds));
  if (locationIds.length) parts.push(inArray(table.id, locationIds));
  if (parts.length === 0) return sql`false`;
  return or(...parts)!;
}

/** The shops a centre user works in (centre roles are always given per shop). */
export function centreLocationIds(actor: Actor): string[] {
  return [...new Set(actor.assignments.filter((a) => a.scopeKind === 'location' && a.scopeId && roleHas(a.role, 'centre.workspace')).map((a) => a.scopeId!))];
}
