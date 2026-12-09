export function birthdaysOn(customers, date) {
  const monthDay = date.slice(5);
  return customers
    .filter(({birth}) => typeof birth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(birth) && birth.slice(5) === monthDay)
    .sort((a,b) => a.name.localeCompare(b.name,'ko') || a.id.localeCompare(b.id));
}
