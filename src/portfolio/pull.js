// Pull to refresh. The browser's version is pull.web.js.
import React from 'react';
import { RefreshControl } from 'react-native';

export const usePull = ({ refreshing, onRefresh }) => ({
  indicator: null,
  refreshControl: onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} /> : undefined,
});
