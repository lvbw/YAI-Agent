import type { FastifyRequest } from 'fastify';

/**
 * 脚手架占位身份：读取 `x-user-id`，缺省为 `dev-user`。
 * TODO(全栈)：接入正式登录（手机号/邮箱验证码）后，替换为校验后的会话用户，禁止信任客户端自报 id。
 */
export function getUserId(request: FastifyRequest): string {
  const header = request.headers['x-user-id'];
  const value = Array.isArray(header) ? header[0] : header;
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 128) : 'dev-user';
}
