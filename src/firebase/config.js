import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyBV0SHmlGipVYeehHxcspijKpMUiqzuc4g',
  authDomain: 'domino-online-284ea.firebaseapp.com',
  databaseURL: 'https://domino-online-284ea-default-rtdb.firebaseio.com',
  projectId: 'domino-online-284ea',
  storageBucket: 'domino-online-284ea.firebasestorage.app',
  messagingSenderId: '272447713318',
  appId: '1:272447713318:web:30e30d8df23e6f3cbb36e7',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getDatabase(app);
export default app;