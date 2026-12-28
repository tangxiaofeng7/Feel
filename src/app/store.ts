import { useLayoutEffect, useState } from 'preact/hooks';

/** 会在界面之外变化的数据，例如网址、数据仓库和今天的日期。 */
export interface Store<T> {
  /** 当前的值。没有变化时必须返回同一个引用。 */
  readonly state: T;
  /** 返回用来取消订阅的函数。 */
  subscribe(listener: () => void): () => void;
}

/** 读取外部数据，变化后自动重新渲染。不要自己写“先读取、再订阅”，两步之间的变化会丢失。 */
export function useStore<T>(store: Store<T>): T {
  const [state, setState] = useState(store.state);
  useLayoutEffect(() => {
    const update = () => setState(store.state);
    const unsubscribe = store.subscribe(update);
    // 从首次读取到开始订阅，数据可能已经变化。
    update();
    return unsubscribe;
  }, [store]);
  return state;
}
