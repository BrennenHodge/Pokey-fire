import React from 'react';
import { Image } from 'react-native';
import flame from './flame.png';

export const Flame = ({ size }) => <Image source={flame} style={{ width: size * 0.58, height: size }} />;
