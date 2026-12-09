import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { clearCredentials, setCredentials } from '../auth/authSlice';

const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';

const rawBaseQuery = fetchBaseQuery({
  baseUrl,
  credentials: 'include',
  timeout: 60_000,
  prepareHeaders(headers, { getState }) {
    const token = getState().auth.accessToken;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  },
});

let refreshPromise = null;

async function baseQueryWithReauth(args, api, extraOptions) {
  let result = await rawBaseQuery(args, api, extraOptions);

  const reqUrl = typeof args === 'string' ? args : args.url;
  const isAuthEndpoint =
    reqUrl.includes('/auth/login') ||
    reqUrl.includes('/auth/register') ||
    reqUrl.includes('/auth/refresh');

  if (result.error && result.error.status === 401 && !isAuthEndpoint) {
    if (!refreshPromise) {
      refreshPromise = rawBaseQuery({ url: '/auth/refresh', method: 'POST' }, api, extraOptions)
        .then((res) => {
          if (res.data?.success && res.data?.data?.accessToken) {
            api.dispatch(
              setCredentials({
                user: res.data.data.user,
                accessToken: res.data.data.accessToken,
              }),
            );
            return true;
          }
          api.dispatch(clearCredentials());
          return false;
        })
        .catch(() => {
          api.dispatch(clearCredentials());
          return false;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    const refreshed = await refreshPromise;
    if (refreshed) {
      result = await rawBaseQuery(args, api, extraOptions);
    }
  }

  return result;
}

export const slotsyncApi = createApi({
  reducerPath: 'slotsyncApi',
  baseQuery: baseQueryWithReauth,
  tagTypes: ['Slot', 'Booking', 'Roster', 'Analytics', 'Counsellor', 'Audit'],
  endpoints: (builder) => ({
    login: builder.mutation({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
    }),
    register: builder.mutation({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
    }),
    logout: builder.mutation({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
    }),
    getMe: builder.query({
      query: () => '/auth/me',
    }),
    getCounsellors: builder.query({
      query: () => '/users/counsellors',
      providesTags: ['Counsellor'],
    }),
    createCounsellor: builder.mutation({
      query: (body) => ({ url: '/users/counsellors', method: 'POST', body }),
      invalidatesTags: ['Counsellor'],
    }),
    getSlots: builder.query({
      query: (params = {}) => {
        const search = new URLSearchParams();
        if (params.from) search.set('from', params.from);
        if (params.to) search.set('to', params.to);
        if (params.counsellorId) search.set('counsellorId', params.counsellorId);
        if (params.cursor) search.set('cursor', params.cursor);
        if (params.limit) search.set('limit', String(params.limit));
        const qs = search.toString();
        return `/slots${qs ? `?${qs}` : ''}`;
      },
      providesTags: [{ type: 'Slot', id: 'LIST' }],
    }),
    createSlot: builder.mutation({
      query: (body) => ({ url: '/slots', method: 'POST', body }),
      invalidatesTags: [{ type: 'Slot', id: 'LIST' }, 'Analytics'],
    }),
    updateSlot: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/slots/${id}`, method: 'PATCH', body }),
      invalidatesTags: [{ type: 'Slot', id: 'LIST' }, 'Roster', 'Analytics'],
    }),
    getSlotRoster: builder.query({
      query: (slotId) => `/slots/${slotId}/roster`,
      providesTags: (_res, _err, slotId) => [{ type: 'Roster', id: slotId }],
    }),
    getMyBookings: builder.query({
      query: () => '/bookings/my',
      providesTags: ['Booking'],
    }),
    createBooking: builder.mutation({
      query: ({ slotId, idempotencyKey }) => ({
        url: '/bookings',
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: { slotId },
      }),
      async onQueryStarted({ slotId }, { dispatch, getState, queryFulfilled }) {
        const entries = slotsyncApi.util.selectInvalidatedBy(getState(), [
          { type: 'Slot', id: 'LIST' },
        ]);
        const patches = entries.map(({ originalArgs }) =>
          dispatch(
            slotsyncApi.util.updateQueryData('getSlots', originalArgs, (draft) => {
              const target = draft?.data?.slots?.find((s) => s._id === slotId);
              if (target && target.seatsLeft > 0) {
                target.bookedCount += 1;
                target.seatsLeft -= 1;
              }
            }),
          ),
        );
        try {
          await queryFulfilled;
        } catch {
          patches.forEach((patch) => patch.undo());
        }
      },
      invalidatesTags: [{ type: 'Slot', id: 'LIST' }, 'Booking', 'Analytics'],
    }),
    cancelBooking: builder.mutation({
      query: (bookingId) => ({ url: `/bookings/${bookingId}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Slot', id: 'LIST' }, 'Booking', 'Analytics'],
    }),
    joinWaitlist: builder.mutation({
      query: (slotId) => ({ url: '/waitlist', method: 'POST', body: { slotId } }),
      invalidatesTags: ['Booking'],
    }),
    markOutcome: builder.mutation({
      query: ({ bookingId, status }) => ({
        url: `/bookings/${bookingId}/outcome`,
        method: 'PATCH',
        body: { status },
      }),
      invalidatesTags: ['Roster', 'Analytics'],
    }),
    getCounsellorAnalytics: builder.query({
      query: (id) => `/analytics/counsellor/${id}`,
      providesTags: ['Analytics'],
    }),
    getInstituteAnalytics: builder.query({
      query: () => '/analytics/institute',
      providesTags: ['Analytics'],
    }),
    getAuditLogs: builder.query({
      query: (params = {}) => {
        const search = new URLSearchParams();
        if (params.entity) search.set('entity', params.entity);
        if (params.id) search.set('id', params.id);
        if (params.cursor) search.set('cursor', params.cursor);
        if (params.limit) search.set('limit', String(params.limit));
        const qs = search.toString();
        return `/audit${qs ? `?${qs}` : ''}`;
      },
      providesTags: ['Audit'],
    }),
  }),
});

export const {
  useLoginMutation,
  useRegisterMutation,
  useLogoutMutation,
  useGetMeQuery,
  useGetCounsellorsQuery,
  useCreateCounsellorMutation,
  useGetSlotsQuery,
  useCreateSlotMutation,
  useUpdateSlotMutation,
  useGetSlotRosterQuery,
  useGetMyBookingsQuery,
  useCreateBookingMutation,
  useCancelBookingMutation,
  useJoinWaitlistMutation,
  useMarkOutcomeMutation,
  useGetCounsellorAnalyticsQuery,
  useGetInstituteAnalyticsQuery,
  useGetAuditLogsQuery,
} = slotsyncApi;
