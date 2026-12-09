export {health,localText} from '../ui/martin-privacy.js';

// An explicit processing objection is distinct from permission to contact.
export function aiReadableDesk(state) {
  const denied=new Set(state.customers.filter(c=>c.ai_processing_denied===true).map(c=>c.id));
  if(!denied.size)return state;
  const allowed=row=>!denied.has(row.customer_id);
  return {...state,customers:state.customers.filter(c=>!denied.has(c.id)),
    consultations:state.consultations.filter(allowed),events:state.events.filter(allowed),tasks:state.tasks.filter(allowed)};
}
