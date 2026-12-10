import { useState } from 'react';
import { ImageOff } from 'lucide-react';

function Inner({ src, alt, className, fit, priority }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-cream-deep text-forest/35 ${className}`} role="img" aria-label={alt || 'Image unavailable'}>
        <ImageOff className="h-8 w-8" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      onError={() => setFailed(true)}
      className={`${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`}
    />
  );
}

/** Image with lazy loading and a graceful fallback when the URL is missing or broken. */
export default function SafeImage({ src, alt = '', className = 'h-full w-full', fit = 'contain', priority = false }) {
  return <Inner key={src || 'none'} src={src} alt={alt} className={className} fit={fit} priority={priority} />;
}
