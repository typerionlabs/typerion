import {useId, useState} from 'react';
import {
  Button,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorThumb,
  DialogTrigger,
  Group,
  Input,
  parseColor,
  SliderTrack
} from 'react-aria-components';
import type {Color} from 'react-aria-components';

import {useRequestedOpen} from '#/lazyPicker.ts';
import {Popover} from '#/Popover.tsx';
import {colorPicker} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * A color picked on a square of saturation and brightness and a track of hue, or typed as hex, built on
 * React Aria so the keyboard, a screen reader and touch each work. It takes the resting field's place,
 * in the same box.
 */
export function ColorPickerField({
  label,
  labelId,
  value,
  isOpenAtStart,
  isFocusedAtStart,
  onClose,
  onChange
}: {
  label: string;
  labelId: string;
  value: string;
  isOpenAtStart: boolean;
  isFocusedAtStart: boolean;
  onClose: () => void;
  onChange: (value: string) => void;
}) {
  // While the picker is open it shows the color being dragged, so a value that comes back mid-drag,
  // carrying an older color, never pulls the thumb back.
  const [draft, setDraft] = useState<Color | undefined>(undefined);
  const open = useRequestedOpen(isOpenAtStart, onClose);
  const buttonId = useId();
  const classes = colorPicker();
  // A typed hex stays as typed while it is the value, and gives way once the value moves on, as on Reset.
  const isDraftShown =
    draft !== undefined && (open.isOpen || draft.toString('hex').toLowerCase() === value.toLowerCase());
  return (
    <ColorPicker
      value={isDraftShown ? draft : parseColor(value)}
      onChange={color => {
        setDraft(color);
        onChange(color.toString('hex').toLowerCase());
      }}
    >
      <Group className={classes.field} aria-labelledby={labelId}>
        <DialogTrigger
          isOpen={open.isOpen}
          onOpenChange={isOpening => {
            if (!isOpening) {
              setDraft(undefined);
            }
            open.onOpenChange(isOpening);
          }}
        >
          <Button
            className={classes.swatchButton}
            id={buttonId}
            aria-label="Color picker"
            aria-labelledby={`${buttonId} ${labelId}`}
            autoFocus={isFocusedAtStart}
          >
            <ColorSwatch className={classes.swatch} />
          </Button>
          <Popover label={label} placement="bottom start">
            <ColorArea className={classes.area} colorSpace="hsb" xChannel="saturation" yChannel="brightness">
              <ColorThumb className={classes.thumb} />
            </ColorArea>
            <ColorSlider colorSpace="hsb" channel="hue" aria-label="Hue">
              <SliderTrack className={classes.hueTrack} data-hue-track="">
                <ColorThumb className={classes.thumb} />
              </SliderTrack>
            </ColorSlider>
          </Popover>
        </DialogTrigger>
        <ColorField aria-labelledby={labelId}>
          <Input className={classes.hex} />
        </ColorField>
      </Group>
    </ColorPicker>
  );
}
