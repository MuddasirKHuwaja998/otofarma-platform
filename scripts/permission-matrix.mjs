/**
 * Writes docs/permission-matrix.md from the role definitions in shared/src/permissions.ts,
 * so the document always matches what the server enforces. Run: npm run docs:permissions
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOC_CLASSES, PERMISSIONS, REVIEWER_FOCUS, ROLE_PERMISSIONS, ROLES, canSeeTerms, visibleDocClasses } from '../shared/src/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LABEL = {
  hq_admin: 'Administrator',
  deal_manager: 'Deal manager',
  hq_approver: 'HQ approver',
  hq_reviewer: 'HQ reviewer',
  network_ops: 'Network operations',
  warehouse: 'Warehouse',
  centre_manager: 'Centre manager',
  centre_staff: 'Centre staff',
  hq_clinical: 'Clinical lead',
  hq_contracts: 'Contracts office',
  hq_finance: 'Finance office',
  owner: 'Owner',
};
const LATER = new Set(['location.activate', 'reports.view', 'centre.team']);

const head = `| Permission | ${ROLES.map((r) => LABEL[r]).join(' | ')} |\n|---|${ROLES.map(() => ':-:').join('|')}|`;
const rows = PERMISSIONS.map((p) => `| \`${p}\`${LATER.has(p) ? ' ¹' : ''} | ${ROLES.map((r) => (ROLE_PERMISSIONS[r].includes(p) ? '●' : '')).join(' | ')} |`);

const holders = [
  ['Deal manager', visibleDocClasses('deal_manager', null), canSeeTerms('deal_manager', null)],
  ['HQ approver', visibleDocClasses('hq_approver', null), canSeeTerms('hq_approver', null)],
  ...REVIEWER_FOCUS.map((f) => [`HQ reviewer (${f})`, visibleDocClasses('hq_reviewer', f), canSeeTerms('hq_reviewer', f)]),
  ['Everyone else', [], false],
];
const docHead = `| Who | ${DOC_CLASSES.join(' | ')} | Offer terms |\n|---|${DOC_CLASSES.map(() => ':-:').join('|')}|:-:|`;
const docRows = holders.map(([who, classes, terms]) => `| ${who} | ${DOC_CLASSES.map((c) => (classes.includes(c) ? '●' : '')).join(' | ')} | ${terms ? '●' : ''} |`);

const md = `# Permission matrix

Generated from \`shared/src/permissions.ts\` by \`npm run docs:permissions\`. The server checks these on every
request; the web app only uses them to decide what to show.

## Roles and permissions

${head}
${rows.join('\n')}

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

${docHead}
${docRows.join('\n')}

Tax codes of parties are masked for anyone who cannot see identity documents.

## Rules enforced by the server

- Nobody approves their own offer version; a submission is refused if the designated approver is the submitter.
- Each version goes to the approver whose band (approval rules) covers its agreed price.
- Any change to an approved version creates a new version; only the latest approved version can be issued.
- Stage changes follow the pipeline one step at a time and only when every requirement is met.
- Privileged roles (administrator, deal manager, approver, reviewer, network operations) must use two-step sign-in,
  except in demo mode.
- The audit log is append-only: a database trigger rejects any update or delete.
`;

fs.writeFileSync(path.join(ROOT, 'docs', 'permission-matrix.md'), md);
console.log('docs/permission-matrix.md written');
