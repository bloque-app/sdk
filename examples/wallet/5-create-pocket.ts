import { SDK } from '../../packages/sdk/src/index';

const bloque = new SDK({
  origin: 'bloque-root',
  auth: {
    type: 'originKey',
    originKey: process.env.ORIGIN_KEY!,
  },
  // mode: 'sandbox',
  baseUrl: 'http://localhost:3000',
});

const user = await bloque.register('david', {
  type: 'individual',
  profile: {
    email: 'david@bloque.app',
    firstName: 'David',
    lastName: 'Doe',
    phone: '+573178901234',
    birthdate: '1990-01-01',
    countryOfBirthCode: 'USA',
    countryOfResidenceCode: 'USA',
    personalIdType: 'SSN',
    personalIdNumber: '1234567890',
  },
});

console.log(user.accessToken);
