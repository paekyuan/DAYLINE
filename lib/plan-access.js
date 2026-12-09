// Paid/base entitlement and complimentary grants are independent.
export const grantActive = (alias,time)=>`${alias}.action<>'revoke' AND (${alias}.expires IS NULL OR ${alias}.expires>${time})`;
export const latestGrant = owner=>`SELECT seq FROM console_grants WHERE owner=${owner} ORDER BY seq DESC LIMIT 1`;
export const planColumns = time=>`CASE WHEN p.plan='plus' OR (${grantActive('g',time)}) THEN 'plus' ELSE 'free' END AS plan,
  CASE WHEN p.plan='plus' THEN 'existing' WHEN ${grantActive('g',time)} THEN 'complimentary' ELSE 'free' END AS plan_type`;
export function planLimitSql(){
  return `CASE WHEN (SELECT plan FROM ai_account_plans WHERE owner=?)='plus'
    OR EXISTS(SELECT 1 FROM console_grants g WHERE g.seq=(${latestGrant('?')}) AND ${grantActive('g','?')}) THEN ? ELSE ? END`;
}
