"use client";

import { useState } from 'react';
import { Building2, User } from 'lucide-react';

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackType?: 'avatar' | 'property';
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackType = 'avatar',
}: ResilientImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-surface-subtle text-on-surface-muted border border-outline ${className}`}
      >
        {fallbackType === 'property' ? (
          <Building2 className="w-8 h-8 opacity-40" aria-hidden="true" />
        ) : (
          <User className="w-4 h-4 opacity-50" aria-hidden="true" />
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
