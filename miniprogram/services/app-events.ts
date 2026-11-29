export type EventListener<T> = (event: T) => void;

export class EventBus<T> {
  private readonly listeners = new Set<EventListener<T>>();

  on(listener: EventListener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: T): void {
    this.listeners.forEach((listener) => listener(event));
  }
}

export interface FavoriteChangeEvent {
  storeId: string;
  favorite: boolean;
}

export type HomeView = 'map' | 'stores' | 'local' | 'favorites';

export const favoriteEvents = new EventBus<FavoriteChangeEvent>();

export interface FollowChangeEvent {
  bloggerId: string;
  following: boolean;
}

export const followEvents = new EventBus<FollowChangeEvent>();

let pendingHomeView: HomeView | null = null;

export function setHomeNavigationIntent(view: HomeView): void {
  pendingHomeView = view;
}

export function consumeHomeNavigationIntent(): HomeView | null {
  const view = pendingHomeView;
  pendingHomeView = null;
  return view;
}

/** 从「我的」页跳转到博主 Tab 时，携带「只看我关注的」意图（switchTab 不能带参数）。 */
let pendingBloggersFollowFilter = false;

export function setBloggersFollowFilterIntent(): void {
  pendingBloggersFollowFilter = true;
}

export function consumeBloggersFollowFilterIntent(): boolean {
  const pending = pendingBloggersFollowFilter;
  pendingBloggersFollowFilter = false;
  return pending;
}
