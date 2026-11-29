export type ImageDirectory = 'stores' | 'bloggers' | 'videos';

export type ImageAssociationType = 'blogger' | 'video' | 'store';

export type ImageStatus = 'draft' | 'published' | 'offline';

export interface Image {
  id: string;
  fileId: string;
  directory: ImageDirectory;
  title: string;
  associationType: ImageAssociationType | null;
  associationId: string | null;
  status: ImageStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}
