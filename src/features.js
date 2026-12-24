export const RADIO_CONFIG={
  apiBase:import.meta.env.VITE_RADIO_API_BASE,
  streamUrl:import.meta.env.VITE_RADIO_STREAM_URL,
};
export const RADIO_ENABLED=import.meta.env.VITE_RADIO_ENABLED==='true'&&Boolean(RADIO_CONFIG.apiBase&&RADIO_CONFIG.streamUrl);
