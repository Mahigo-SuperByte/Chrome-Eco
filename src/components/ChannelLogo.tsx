import { CHROME_ECO_LOGO_SRC, RELEASE_CHANNELS } from '../data/ecoData';
import type { ReleaseChannel } from '../types';

interface ChannelLogoProps {
  channel: ReleaseChannel;
  size?: number;
  className?: string;
}

export function ChannelLogo({ channel, size = 84, className = '' }: ChannelLogoProps) {
  const config = RELEASE_CHANNELS.find((c) => c.id === channel) ?? RELEASE_CHANNELS[0];

  return (
    <img
      src={CHROME_ECO_LOGO_SRC}
      alt={`${config.name} logo`}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      className={`select-none object-contain shrink-0 transition-[filter,transform] duration-200 ${className}`}
      style={{
        width: size,
        height: size,
        filter: config.logoFilter,
      }}
    />
  );
}
