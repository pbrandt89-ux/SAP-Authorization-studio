export const VALIDATION_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
  FUNCTIONAL_REVIEW: 'FUNCTIONAL_REVIEW',
  IAM_REVIEW: 'IAM_REVIEW',
  READY_FOR_BUILD: 'READY_FOR_BUILD'
});

export const VALIDATION_STEPS = Object.freeze([
  { id: 'DRAFT', label: 'Conception', owner: 'Role Engineer' },
  { id: 'FUNCTIONAL_REVIEW', label: 'Validation fonctionnelle', owner: 'Business Process Owner' },
  { id: 'IAM_REVIEW', label: 'Validation IAM & conformité', owner: 'IAM Administrator' },
  { id: 'READY_FOR_BUILD', label: 'Prêt pour création', owner: 'Role Engineering' }
]);

export const FUNCTIONAL_CHECKS = Object.freeze([
  ['scope', 'Le profil métier, ses responsabilités et la population cible sont corrects.'],
  ['content', 'Les Business Catalogs répondent au besoin ; les IAM Apps ont été vérifiées en drill-down.'],
  ['strategy', 'La distinction profil/rôle, la stratégie Master + Derived / Standalone et le nommage sont validés.'],
  ['license', 'La Price Category, le niveau FUE, les License Drivers, le split et les add-ons sont acceptés.']
]);

export const IAM_CHECKS = Object.freeze([
  ['leastPrivilege', 'Le principe du moindre privilège est respecté.'],
  ['restrictions', 'Les restrictions organisationnelles sont définies ou non applicables.'],
  ['sod', 'Les accès critiques et les risques SoD ont été examinés.']
]);

const now = () => new Date().toISOString();
const normalizeText = value => String(value || '').trim();
const allChecked = (checks, required) => required.every(([id]) => checks?.[id] === true);

export function createValidationWorkflow() {
  return {
    status: VALIDATION_STATUS.DRAFT,
    functionalChecks: {},
    iamChecks: {},
    functionalReviewer: '',
    iamReviewer: '',
    functionalComment: '',
    iamComment: '',
    submittedSignature: '',
    submittedAt: '',
    functionalApprovedAt: '',
    readyAt: '',
    history: [{ at: now(), action: 'DRAFT_CREATED', actor: 'Role Engineer', comment: 'Proposition créée.' }]
  };
}

export function statusLabel(status) {
  return ({
    DRAFT: 'Brouillon',
    CHANGES_REQUESTED: 'Corrections demandées',
    FUNCTIONAL_REVIEW: 'En validation fonctionnelle',
    IAM_REVIEW: 'En validation IAM',
    READY_FOR_BUILD: 'Prêt pour création'
  })[status] || 'Brouillon';
}

export function statusTone(status) {
  if (status === VALIDATION_STATUS.READY_FOR_BUILD) return 'good';
  if (status === VALIDATION_STATUS.CHANGES_REQUESTED) return 'bad';
  if ([VALIDATION_STATUS.FUNCTIONAL_REVIEW, VALIDATION_STATUS.IAM_REVIEW].includes(status)) return 'warn';
  return '';
}

export function isDesignLocked(workflow) {
  return [VALIDATION_STATUS.FUNCTIONAL_REVIEW, VALIDATION_STATUS.IAM_REVIEW, VALIDATION_STATUS.READY_FOR_BUILD].includes(workflow?.status);
}

export function currentStepIndex(status) {
  if (status === VALIDATION_STATUS.READY_FOR_BUILD) return 3;
  if (status === VALIDATION_STATUS.IAM_REVIEW) return 2;
  if (status === VALIDATION_STATUS.FUNCTIONAL_REVIEW) return 1;
  return 0;
}

export function submitForFunctionalReview(workflow, signature, actor = 'Role Engineer') {
  if (![VALIDATION_STATUS.DRAFT, VALIDATION_STATUS.CHANGES_REQUESTED].includes(workflow.status)) throw new Error('Le rôle ne peut pas être soumis dans son état actuel.');
  if (!normalizeText(signature)) throw new Error('La signature de conception est obligatoire.');
  workflow.status = VALIDATION_STATUS.FUNCTIONAL_REVIEW;
  workflow.submittedSignature = signature;
  workflow.submittedAt = now();
  workflow.functionalChecks = {};
  workflow.iamChecks = {};
  workflow.functionalReviewer = '';
  workflow.iamReviewer = '';
  workflow.functionalComment = '';
  workflow.iamComment = '';
  workflow.history.unshift({ at: workflow.submittedAt, action: 'SUBMITTED_FUNCTIONAL', actor, comment: 'Rôle soumis au Business Process Owner.' });
  return workflow;
}

export function approveFunctional(workflow, reviewer, comment = '') {
  if (workflow.status !== VALIDATION_STATUS.FUNCTIONAL_REVIEW) throw new Error('Le rôle n’est pas en validation fonctionnelle.');
  const actor = normalizeText(reviewer);
  if (!actor) throw new Error('Le nom du valideur fonctionnel est obligatoire.');
  if (!allChecked(workflow.functionalChecks, FUNCTIONAL_CHECKS)) throw new Error('Tous les contrôles fonctionnels doivent être confirmés.');
  workflow.functionalReviewer = actor;
  workflow.functionalComment = normalizeText(comment);
  workflow.functionalApprovedAt = now();
  workflow.status = VALIDATION_STATUS.IAM_REVIEW;
  workflow.history.unshift({ at: workflow.functionalApprovedAt, action: 'FUNCTIONAL_APPROVED', actor, comment: workflow.functionalComment || 'Validation fonctionnelle accordée.' });
  return workflow;
}

export function approveIam(workflow, reviewer, comment = '') {
  if (workflow.status !== VALIDATION_STATUS.IAM_REVIEW) throw new Error('Le rôle n’est pas en validation IAM.');
  const actor = normalizeText(reviewer);
  if (!actor) throw new Error('Le nom du valideur IAM est obligatoire.');
  if (!allChecked(workflow.iamChecks, IAM_CHECKS)) throw new Error('Tous les contrôles IAM doivent être confirmés.');
  workflow.iamReviewer = actor;
  workflow.iamComment = normalizeText(comment);
  workflow.readyAt = now();
  workflow.status = VALIDATION_STATUS.READY_FOR_BUILD;
  workflow.history.unshift({ at: workflow.readyAt, action: 'IAM_APPROVED', actor, comment: workflow.iamComment || 'Rôle validé et prêt pour création.' });
  return workflow;
}

export function requestChanges(workflow, reviewer, comment, stage) {
  const expected = stage === 'IAM' ? VALIDATION_STATUS.IAM_REVIEW : VALIDATION_STATUS.FUNCTIONAL_REVIEW;
  if (workflow.status !== expected) throw new Error('La demande de correction ne correspond pas à l’étape active.');
  const actor = normalizeText(reviewer);
  const reason = normalizeText(comment);
  if (!actor) throw new Error('Le nom du valideur est obligatoire.');
  if (!reason) throw new Error('Le motif de correction est obligatoire.');
  workflow.status = VALIDATION_STATUS.CHANGES_REQUESTED;
  workflow.history.unshift({ at: now(), action: `${stage}_CHANGES_REQUESTED`, actor, comment: reason });
  return workflow;
}

export function reopenDraft(workflow, actor = 'Role Engineer', comment = 'Conception rouverte.') {
  if (workflow.status === VALIDATION_STATUS.DRAFT) return workflow;
  workflow.status = VALIDATION_STATUS.DRAFT;
  workflow.submittedSignature = '';
  workflow.functionalChecks = {};
  workflow.iamChecks = {};
  workflow.functionalReviewer = '';
  workflow.iamReviewer = '';
  workflow.functionalApprovedAt = '';
  workflow.readyAt = '';
  workflow.history.unshift({ at: now(), action: 'REOPENED_DRAFT', actor: normalizeText(actor) || 'Role Engineer', comment: normalizeText(comment) || 'Conception rouverte.' });
  return workflow;
}
