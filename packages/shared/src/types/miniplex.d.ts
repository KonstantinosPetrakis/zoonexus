declare module 'miniplex' {
  export interface IEvent<T> {
    add(listener: (value: T) => void): () => void;
    remove(listener: (value: T) => void): void;
    clear(): void;
  }

  export class Bucket<E = any> implements Iterable<E> {
    entities: E[];
    size: number;
    [Symbol.iterator](): Iterator<E>;
    add(entity: E): E;
    remove(entity: E): E | undefined;
    has(entity: E): boolean;
    clear(): void;
    onEntityAdded: IEvent<E>;
    onEntityRemoved: IEvent<E>;
  }

  export class Query<E = any> extends Bucket<E> {
    evaluate(entity: E): void;
  }

  export class World<E = any> extends Bucket<E> {
    with<P extends keyof E>(...components: P[]): Query<E & Required<Pick<E, P>>>;
    without<P extends keyof E>(...components: P[]): Query<E>;
  }

  export const queue: {
    add(fn: () => void): void;
    flush(): void;
  };
}
