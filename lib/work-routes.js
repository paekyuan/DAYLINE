// Portable forwards this subset to the shared Work API handler.
export const portableWorkRoutes = new Set([
  '/api/consultation/analyze',
  '/api/consultation-qa/state',
  '/api/consultation-qa/action',
  '/api/consultation-qa/analyze',
  '/api/radar/qa',
  '/api/radar',
  '/api/customer-intake',
  '/api/customer-transition',
  '/api/state',
  '/api/action',
  '/api/briefing/ai',
  '/api/martin/work-analysis',
  '/api/profile',
  '/api/ai/usage',
  '/api/chat/sessions',
  '/api/chat',
]);

// Hosted routes also apply the Sites account and service checks.
export const hostedWorkRoutes = new Set([
  ...portableWorkRoutes,
  '/api/widgets',
  '/api/guest-import',
  '/api/visits/map',
  '/api/chat/qa/sessions',
  '/api/ai/test',
  '/api/martin/images',
  '/api/martin/image-schedules',
]);
