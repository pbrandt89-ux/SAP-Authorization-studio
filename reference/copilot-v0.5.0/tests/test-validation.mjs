import {
  VALIDATION_STATUS, FUNCTIONAL_CHECKS, IAM_CHECKS,
  createValidationWorkflow, isDesignLocked, submitForFunctionalReview,
  approveFunctional, approveIam, requestChanges, reopenDraft
} from '../src/validation-workflow.js';

const assert=(condition,message)=>{if(!condition)throw new Error(`FAIL: ${message}`);console.log(`PASS: ${message}`);};
const complete=(target,items)=>Object.assign(target,Object.fromEntries(items.map(([id])=>[id,true])));

const workflow=createValidationWorkflow();
assert(workflow.status===VALIDATION_STATUS.DRAFT,'une nouvelle proposition démarre en brouillon');
assert(!isDesignLocked(workflow),'le brouillon reste éditable');
submitForFunctionalReview(workflow,'ZM_TEST|MASTER_DERIVED|A|B');
assert(workflow.status===VALIDATION_STATUS.FUNCTIONAL_REVIEW,'la soumission ouvre la validation fonctionnelle');
assert(isDesignLocked(workflow),'la conception soumise est verrouillée');

let blocked=false;
try{approveFunctional(workflow,'Business Owner');}catch{blocked=true;}
assert(blocked,'l’approbation fonctionnelle est bloquée si la checklist est incomplète');
complete(workflow.functionalChecks,FUNCTIONAL_CHECKS);
approveFunctional(workflow,'Business Owner','Périmètre approuvé');
assert(workflow.status===VALIDATION_STATUS.IAM_REVIEW,'l’approbation fonctionnelle ouvre le gate IAM');

blocked=false;
try{approveIam(workflow,'IAM Admin');}catch{blocked=true;}
assert(blocked,'l’approbation IAM est bloquée si la checklist est incomplète');
complete(workflow.iamChecks,IAM_CHECKS);
approveIam(workflow,'IAM Admin','Contrôles terminés');
assert(workflow.status===VALIDATION_STATUS.READY_FOR_BUILD,'les deux approbations rendent le rôle prêt pour création');
assert(workflow.history.some(item=>item.action==='FUNCTIONAL_APPROVED')&&workflow.history.some(item=>item.action==='IAM_APPROVED'),'la piste d’audit conserve les deux décisions');

reopenDraft(workflow,'Role Engineer','Évolution du contenu');
assert(workflow.status===VALIDATION_STATUS.DRAFT&&!isDesignLocked(workflow),'la réouverture invalide les validations et déverrouille le design');
submitForFunctionalReview(workflow,'ZM_TEST|MASTER_DERIVED|C');
requestChanges(workflow,'Business Owner','Ajouter le catalogue de consultation','FUNCTIONAL');
assert(workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED,'le Business Process Owner peut demander des corrections');
assert(!isDesignLocked(workflow),'une demande de correction rend la proposition éditable');

console.log(JSON.stringify({status:workflow.status,historyEntries:workflow.history.length},null,2));
