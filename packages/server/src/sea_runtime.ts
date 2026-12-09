interface SeaModule {
  isSea(): boolean;
}

interface ProcessWithBuiltinModule {
  getBuiltinModule?: (id: 'node:sea') => SeaModule | undefined;
}

export function isRunningAsSea(): boolean {
  const proc: ProcessWithBuiltinModule = process;
  return proc.getBuiltinModule?.('node:sea')?.isSea() ?? false;
}
