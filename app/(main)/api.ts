import axiosClient from '@/lib/axiosClient';

export const getUserProfile = (force = false) => {
  return axiosClient.get(`/api/user/me${force ? `?_t=${Date.now()}` : ''}`);
};

export const updateUserProfile = (data: {
  username: string;
  avatar_url?: string;
  password?: string;
  new_password?: string;
}) => {
  return axiosClient.put('/api/user/me', data);
};
