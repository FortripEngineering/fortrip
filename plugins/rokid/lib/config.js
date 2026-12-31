// The public client ID of the glasses' own OAuth application in Clerk (device
// authorization): not a secret. Changing it signs every user out.
export const CLIENT_ID = 'iBYBjLa6tMZx9rO6';

// false: the app searches and reads orders, but makes none.
export const ORDERING = true;

export const request = (url, options) => fetch(url, options);
