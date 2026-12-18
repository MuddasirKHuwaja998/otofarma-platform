# Permission matrix

Generated from `shared/src/permissions.ts` by `npm run docs:permissions`. The server checks these on every
request; the web app only uses them to decide what to show.

## Roles and permissions

| Permission | Owner | Administrator | Deal manager | HQ approver | HQ reviewer | Network operations | Warehouse | Centre manager | Centre staff | Clinical lead | Contracts office | Finance office |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `users.manage` | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `settings.manage` | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `audit.view` | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `deal.view` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |
| `deal.create` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `deal.edit` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `deal.advance` | ● |  | ● | ● |  |  |  |  |  |  |  |  |
| `deal.hold` | ● |  | ● | ● |  |  |  |  |  |  |  |  |
| `deal.reopen` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `deal.duplicate_review` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `deal.assign_owner` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `deal.restricted_view` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |
| `deal.document_upload` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |
| `diligence.manage` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `diligence.review` | ● |  |  | ● | ● |  |  |  |  |  |  |  |
| `diligence.waive` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `offer.prepare` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `offer.submit` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `offer.approve` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `offer.issue` | ● |  | ● |  |  |  |  |  |  |  |  |  |
| `deal.sign` | ● |  | ● | ● |  |  |  |  |  |  |  |  |
| `deal.close` | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `approvals.view` | ● |  | ● | ● |  |  |  |  |  |  |  |  |
| `location.view` | ● | ● |  | ● |  | ● | ● |  |  |  |  |  |
| `location.manage` | ● | ● |  |  |  | ● |  |  |  |  |  |  |
| `location.activate` ¹ | ● |  |  | ● |  |  |  |  |  |  |  |  |
| `catalogue.manage` | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `request.queue` | ● | ● |  | ● |  | ● |  |  |  |  |  |  |
| `fulfilment.manage` | ● | ● |  |  |  | ● | ● |  |  |  |  |  |
| `patient.manage` |  |  |  |  |  |  |  | ● | ● |  |  |  |
| `screening.run` |  |  |  |  |  |  |  | ● | ● |  |  |  |
| `tele.request` |  |  |  |  |  |  |  | ● | ● |  |  |  |
| `clinical.view` | ● |  |  |  |  |  |  |  |  | ● |  |  |
| `clinical.manage` | ● |  |  |  |  |  |  |  |  | ● |  |  |
| `tele.manage` | ● |  |  |  |  |  |  |  |  | ● |  |  |
| `reservation.manage` |  |  |  |  |  |  |  | ● | ● |  |  |  |
| `reservation.discount` | ● |  |  |  |  |  |  | ● |  |  | ● |  |
| `reservation.review` | ● |  |  |  |  |  |  |  |  |  | ● |  |
| `sales.export` | ● |  |  |  |  |  |  | ● |  |  | ● | ● |
| `commission.view` |  |  |  |  |  |  |  | ● |  |  |  |  |
| `commission.manage` | ● |  |  |  |  |  |  |  |  |  |  | ● |
| `reports.view` ¹ | ● | ● |  | ● |  | ● |  |  |  |  |  |  |
| `centre.workspace` |  |  |  |  |  |  |  | ● | ● |  |  |  |
| `centre.team` ¹ |  |  |  |  |  |  |  | ● |  |  |  |  |

¹ Declared now so the matrix is complete; the screens arrive in later milestones (site activation, reports, centre team).

## Scope

Every role is given with a scope, and a person can hold several roles with different scopes:

| Scope | Meaning |
|---|---|
| Whole network | All deals (administrators always have this scope) |
| Region | Deals in that region (a deal manager also sees every deal they are responsible for) |
| Single deal | That deal only |
| Location | Centre roles only: one centre (milestone 3) |

Access can have an end date and stops automatically. Removing access takes effect on the next request,
including in sessions that are already open. Records outside a person's scope answer "not found", so their
existence is not revealed. The administrator manages people and settings but does not see deal content.

## Restricted deal file

Inside a deal a person can see, documents and diligence items are classified. Restricted sections open only for:

| Who | general | finance | payroll | identity | legal | Offer terms |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Deal manager | ● | ● | ● | ● | ● | ● |
| HQ approver | ● | ● | ● | ● | ● | ● |
| HQ reviewer (finance) | ● | ● | ● |  |  | ● |
| HQ reviewer (legal) | ● |  |  | ● | ● |  |
| Everyone else |  |  |  |  |  |  |

Tax codes of parties are masked for anyone who cannot see identity documents.

## Rules enforced by the server

- Nobody approves their own offer version; a submission is refused if the designated approver is the submitter.
- Each version goes to the approver whose band (approval rules) covers its agreed price.
- Any change to an approved version creates a new version; only the latest approved version can be issued.
- Stage changes follow the pipeline one step at a time and only when every requirement is met.
- Privileged roles (administrator, deal manager, approver, reviewer, network operations) must use two-step sign-in,
  except in demo mode.
- The audit log is append-only: a database trigger rejects any update or delete.
