export interface VisitorProfile {
  id: string;
  nickname: string;
  avatarPath: string;
  authenticated: boolean;
  /** 服务端分配的展示 ID（`CS` + 数字，如 CS01）；未登录或补号前为空。 */
  displayId?: string;
  /** 本月已使用的资料修改次数（服务端权威值，客户端不自行计数）。 */
  editCountThisMonth?: number;
  /** 每月允许的资料修改次数上限。 */
  monthlyEditLimit?: number;
}
