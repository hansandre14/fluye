export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
export const validPassword = value => typeof value === 'string' && value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX;
