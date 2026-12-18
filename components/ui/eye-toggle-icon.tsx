'use client';

import React from 'react';
import { cn } from '../../src/lib/utils';

export type EyeToggleProps = React.ComponentProps<'svg'> & {
  hidden: boolean;
  duration?: number;
};

export function EyeToggleIcon({
  hidden,
  className,
  fill = 'none',
  stroke = 'currentColor',
  strokeWidth = 2,
  strokeLinecap = 'round',
  strokeLinejoin = 'round',
  duration = 300,
  ...props
}: EyeToggleProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      strokeLinejoin={strokeLinejoin}
      className={cn('transition-opacity ease-in-out', className)}
      style={{ transitionDuration: `${duration}ms` }}
      {...props}
    >
      <path
        d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
        className={cn(
          'transition-opacity ease-in-out',
          hidden ? 'opacity-60' : 'opacity-100'
        )}
        style={{ transitionDuration: `${duration}ms` }}
      />
      <circle
        cx="12"
        cy="12"
        r="3"
        className={cn(
          'origin-center transition-all ease-in-out',
          hidden ? 'scale-75 opacity-60' : 'scale-100 opacity-100'
        )}
        style={{ transitionDuration: `${duration}ms` }}
      />
      <line
        x1="2"
        y1="2"
        x2="22"
        y2="22"
        strokeDasharray="30"
        strokeDashoffset={hidden ? '0' : '30'}
        className="transition-[stroke-dashoffset] ease-in-out"
        style={{ transitionDuration: `${duration}ms` }}
      />
    </svg>
  );
}