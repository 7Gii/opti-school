/**
 * Pictures a person may send (logo, student photo, gallery), the same list as the API
 * (decision of 05/12/2026): the API reads the real format and stores PNG or JPEG only.
 */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
export const PICTURE_ACCEPT = PICTURE_TYPES.join(',');
