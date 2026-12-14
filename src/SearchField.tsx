import type { ComponentProps } from 'react';
import { Search } from 'lucide-react';

export default function SearchField(props: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <label className="search-field">
      <Search size={16} aria-hidden="true" />
      <input {...props} type="search" />
    </label>
  );
}
