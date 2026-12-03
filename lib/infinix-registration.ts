/** True when `pjsip show contacts` lists a reachable contact for the Infinix endpoint. */
export function infinixRegistered(contactsListing: string): boolean {
  const text = contactsListing.trim();
  if (!text || /no objects found/i.test(text)) return false;
  return /infinix/i.test(text) && /sip:/i.test(text);
}