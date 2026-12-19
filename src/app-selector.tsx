import type { ReactNode } from 'react';
import { Selector, type SelectorOptionType } from '@astryxdesign/core/Selector';

export function AppSelector({ label, hideLabel, value, options, onChange, width = '100%', icon, placeholder, disabled }: {
  label: string;
  hideLabel?: boolean;
  value: string;
  options: SelectorOptionType[];
  onChange: (value: string) => void;
  width?: number | string;
  icon?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
}) {
  return <Selector
    label={label}
    isLabelHidden={hideLabel}
    value={value}
    options={options}
    onChange={onChange}
    width={width}
    size="lg"
    startIcon={icon}
    placeholder={placeholder}
    isDisabled={disabled}
    placement="below"
    presentation="adaptive"
    indicatorPosition="end"
    controlClassName="app-selector-control"
  />;
}
