import type { CommandHandler, CommandId, CommandPayloadMap } from './commandIds';

export interface CommandBus {
  register<K extends CommandId>(commandId: K, handler: CommandHandler<K>): () => void;
  dispatch<K extends CommandId>(
    commandId: K,
    ...args: CommandPayloadMap[K] extends undefined ? [] : [payload: CommandPayloadMap[K]]
  ): boolean;
  hasHandler(commandId: CommandId): boolean;
  clear(): void;
}

export function createCommandBus(): CommandBus {
  const handlers = new Map<CommandId, CommandHandler<CommandId>>();

  return {
    register(commandId, handler) {
      handlers.set(commandId, handler as CommandHandler<CommandId>);
      return () => {
        if (handlers.get(commandId) === handler) {
          handlers.delete(commandId);
        }
      };
    },

    dispatch(commandId, ...args) {
      const handler = handlers.get(commandId);
      if (!handler) {
        return false;
      }
      void handler(args[0] as never);
      return true;
    },

    hasHandler(commandId) {
      return handlers.has(commandId);
    },

    clear() {
      handlers.clear();
    },
  };
}

export const commandBus: CommandBus = createCommandBus();

export function dispatchCommand<K extends CommandId>(
  commandId: K,
  ...args: CommandPayloadMap[K] extends undefined ? [] : [payload: CommandPayloadMap[K]]
): boolean {
  return commandBus.dispatch(commandId, ...args);
}
