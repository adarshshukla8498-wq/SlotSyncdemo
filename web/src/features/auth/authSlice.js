import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  user: null,
  accessToken: null,
  bootstrapped: false,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials(state, action) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.bootstrapped = true;
    },
    clearCredentials(state) {
      state.user = null;
      state.accessToken = null;
      state.bootstrapped = true;
    },
    setBootstrapped(state) {
      state.bootstrapped = true;
    },
  },
});

export const { setCredentials, clearCredentials, setBootstrapped } = authSlice.actions;
export default authSlice.reducer;
