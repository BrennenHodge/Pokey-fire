// On the web these are CSS animations (public/index.html), so they stay smooth while the page is
// busy and switch off with "reduce motion".
import React from 'react';
import { View } from 'react-native';

export const Appear = ({ kind = 'rise', ...props }) => <View {...props} dataSet={{ fx: kind }} />;

export const Pulse = ({ style }) => <View style={style} dataSet={{ fx: 'pulse' }} />;
