import { configureStore } from '@reduxjs/toolkit';
import { slotsyncApi } from '../features/api/slotsyncApi';
import authReducer from '../features/auth/authSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    [slotsyncApi.reducerPath]: slotsyncApi.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware().concat(slotsyncApi.middleware),
});
