import React from 'react';
import { Image } from 'react-native';

export const CardPicture = ({ uri, name, onLoad, onError }) => (
  <Image source={{ uri }} alt={name || 'Card'} resizeMode="cover" onLoad={onLoad} onError={onError} style={{ width: '100%', height: '100%' }} />
);
