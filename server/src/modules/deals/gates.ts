import { DILIGENCE_DONE, NEXT_STAGE, type DiligenceStatus, type Stage } from '@oto/shared';

/**
 * Stage gates (brief section 2): the evidence required to leave each stage.
 * The same function powers the "what blocks the next stage" panel, the advance command
 * and the board drag, so a drag can never skip a check.
 */

export interface GateDeal {
  stage: Stage;
  name: string;
  town: string;
  businessType: string | null;
  dealModel: string | null;
  leadSource: string | null;
  referrer: string | null;
  ownerId: string | null;
  nextActionText: string | null;
  nextActionDue: Date | null;
  rationale: string | null;
  siteVisitOn: string | null;
  nextMeetingAt: Date | null;
  checklistTemplateId: string | null;
  duplicateReview: string;
}

export interface GateBundle {
  deal: GateDeal;
  parties: { id: string; role: string; email: string | null; phone: string | null }[];
  sites: { id: string }[];
  diligence: { requiredFor: string; status: string }[];
  offers: { id: string; kind: string; status: string; versionNo: number }[];
  signedAgreement: boolean;
  signatoryPartyIds: string[];
  otofarmaSignatories: number;
  openMandatoryConditions?: number;
}

export interface Requirement {
  code: string;
  message: string;
  /** For count-based requirements, so the web app can phrase them in each language. */
  count?: number;
}

const req = (code: string, message: string, count?: number): Requirement => (count === undefined ? { code, message } : { code, message, count });

function latestOfKinds(offers: GateBundle['offers'], kinds: string[]) {
  return offers.filter((o) => kinds.includes(o.kind)).sort((a, b) => b.versionNo - a.versionNo)[0];
}

/** Requirements common to every open deal: a responsible person and a dated next action. */
export function baseRequirements(b: GateBundle): Requirement[] {
  const out: Requirement[] = [];
  if (!b.deal.ownerId) out.push(req('owner', 'Assign a responsible person'));
  if (!b.deal.nextActionText || !b.deal.nextActionDue) out.push(req('next_action', 'Set a dated next action'));
  return out;
}

export function unmetToAdvance(b: GateBundle): { target: Stage | null; unmet: Requirement[] } {
  const stage = b.deal.stage;
  const target = NEXT_STAGE[stage] ?? null;
  if (!target) return { target: null, unmet: [] };
  const out: Requirement[] = [...baseRequirements(b)];
  const d = b.deal;

  switch (stage) {
    case 'prospect': {
      if (d.duplicateReview === 'pending') out.push(req('duplicate_review', 'A possible duplicate is waiting for HQ review'));
      if (!d.leadSource && !d.referrer) out.push(req('lead_source', 'Record the lead source or referrer'));
      if (!d.businessType) out.push(req('business_type', 'Choose the business type'));
      if (!d.town) out.push(req('town', 'Record the town'));
      const contact = b.parties.find((p) => p.role === 'owner_contact' && (p.email || p.phone));
      if (!contact) out.push(req('owner_contact', 'Add the owner contact with a phone or email'));
      if (b.sites.length === 0) out.push(req('candidate_sites', 'Add at least one candidate site'));
      break;
    }
    case 'qualified': {
      if (!b.parties.some((p) => p.role === 'decision_maker')) out.push(req('decision_maker', 'Record the decision-maker'));
      if (!d.dealModel) out.push(req('deal_model', 'Choose the operating model (route)'));
      if (!d.rationale) out.push(req('rationale', 'Write the commercial rationale'));
      if (!d.siteVisitOn) out.push(req('site_visit', 'Record the site visit'));
      if (!d.nextMeetingAt) out.push(req('next_meeting', 'Schedule the next meeting'));
      if (!d.checklistTemplateId) out.push(req('checklist', 'Select the diligence checklist'));
      break;
    }
    case 'due_diligence': {
      const blocking = b.diligence.filter((i) => i.requiredFor === 'offer' && !DILIGENCE_DONE.includes(i.status as DiligenceStatus));
      if (b.diligence.length === 0) out.push(req('checklist', 'The diligence checklist has no items'));
      if (blocking.length > 0) out.push(req('diligence_offer', `${blocking.length} diligence item(s) block the offer`, blocking.length));
      break;
    }
    case 'offer': {
      const latest = latestOfKinds(b.offers, ['offer', 'loi']);
      if (!latest) out.push(req('offer_missing', 'Prepare an offer or letter of intent'));
      else if (latest.status !== 'issued') out.push(req('offer_not_issued', 'Issue the latest approved offer version'));
      break;
    }
    case 'final_agreement': {
      const latest = latestOfKinds(b.offers, ['final_agreement']);
      if (!latest) out.push(req('agreement_missing', 'Prepare the final agreement version'));
      else if (latest.status !== 'approved' && latest.status !== 'issued') out.push(req('agreement_not_approved', 'Get HQ approval for the version for signature'));
      out.push(req('sign_action', 'Record the signed agreement (use "Record signing")'));
      break;
    }
    case 'signed': {
      const blockingClose = b.diligence.filter((i) => i.requiredFor === 'closing' && !DILIGENCE_DONE.includes(i.status as DiligenceStatus));
      if (blockingClose.length > 0) out.push(req('diligence_closing', `${blockingClose.length} diligence item(s) block closing`, blockingClose.length));
      if ((b.openMandatoryConditions ?? 0) > 0) out.push(req('conditions', `${b.openMandatoryConditions} mandatory condition(s) still open`, b.openMandatoryConditions ?? 0));
      out.push(req('close_action', 'Closing is confirmed by an authorised closer (milestone 2)'));
      break;
    }
  }
  return { target, unmet: out };
}

/** Requirements for recording a signing (brief section 2, "Signed"). */
export function unmetToSign(b: GateBundle, offerVersionId: string): Requirement[] {
  const out: Requirement[] = [];
  const latest = latestOfKinds(b.offers, ['final_agreement']);
  if (!latest || latest.id !== offerVersionId) out.push(req('agreement_version', 'Sign the latest final agreement version'));
  else if (latest.status !== 'approved' && latest.status !== 'issued') out.push(req('agreement_not_approved', 'That version is not approved'));
  if (!b.signedAgreement) out.push(req('signed_document', 'Upload the executed agreement for that version'));
  const required = b.parties.filter((p) => p.role === 'authorised_signatory').map((p) => p.id);
  const missing = required.filter((id) => !b.signatoryPartyIds.includes(id));
  if (required.length === 0) out.push(req('signatory_party', "Add the seller's authorised signatory to the parties"));
  if (missing.length > 0) out.push(req('signatories', `${missing.length} authorised signatory(ies) not recorded`, missing.length));
  if (b.otofarmaSignatories === 0) out.push(req('otofarma_signatory', 'Record who signed for Otofarma'));
  return out;
}
