import React, { useEffect, useState } from 'react';
import { cipherService } from '../../di/container';

/** Renders a stored ENC- name after the server (or demo cipher) decrypts it. */
export const PlainName: React.FC<{ value: string }> = ({ value }) => {
  const [text, setText] = useState(() => cipherService.decryptName(value));

  useEffect(() => {
    let live = true;
    cipherService.resolvePlain(value).then((plain) => {
      if (live) setText(plain);
    }).catch(() => {
      if (live) setText('[Protected Name]');
    });
    return () => { live = false; };
  }, [value]);

  return <>{text}</>;
};
