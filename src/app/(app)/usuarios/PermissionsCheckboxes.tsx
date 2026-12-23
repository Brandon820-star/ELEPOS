'use client';

import {
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  type UserPermissions,
} from '@/lib/permissions';

export default function PermissionsCheckboxes({
  defaultValues,
  disabled = false,
}: {
  defaultValues: Partial<UserPermissions>;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {PERMISSION_KEYS.map((key) => {
        const meta = PERMISSION_LABELS[key];
        return (
          <label
            key={key}
            className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 text-xs hover:border-zinc-700"
          >
            <input
              type="checkbox"
              name={`perm_${key}`}
              defaultChecked={Boolean(defaultValues[key])}
              disabled={disabled}
              className="mt-0.5 h-4 w-4 rounded border-zinc-600 accent-emerald-500"
            />
            <span>
              <span className="block font-semibold text-zinc-100">{meta.label}</span>
              <span className="block text-[11px] text-zinc-400">{meta.desc}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
