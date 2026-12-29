export const aliasKey = (name: string, presentation?: string | null) =>
  `${name} ${presentation ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
