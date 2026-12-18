// A real <img>: the browser loads it only when it's near the screen, and decodes it off the main thread.
import React from 'react';

const style = { display: 'block', width: '100%', height: '100%', objectFit: 'cover' };

export const CardPicture = ({ uri, name, eager, onLoad, onError }) => (
  <img src={uri} alt={name || 'Card'} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" draggable={false} onLoad={onLoad} onError={onError} style={style} />
);
