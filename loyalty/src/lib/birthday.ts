/** «2001-05-31» → «31.05.2001». */
export const birthdayText = (iso: string) => iso.split('-').reverse().join('.');
