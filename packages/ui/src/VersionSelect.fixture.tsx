import {useState} from 'react';

import {VersionSelect} from '#/VersionSelect.tsx';
import type {VersionSelectProps} from '#/VersionSelect.tsx';

export function VersionFixture(
  props: Pick<VersionSelectProps, 'versions' | 'error' | 'onIntent' | 'onChange'>
) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <VersionSelect
        {...props}
        label="Versions of three"
        value="1.0.0"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        descriptionId="description"
        onChange={value => {
          setIsOpen(false);
          props.onChange(value);
        }}
      />
      <p id="description">Used in scene</p>
    </>
  );
}
