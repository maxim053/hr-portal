import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService, publicUser } from '../users/users.service';
import { PasswordService } from './password.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.users.findForLogin(email);
    const valid = await this.passwords.verify(user?.password_hash, password);
    if (!user || !valid || !user.is_active)
      throw new UnauthorizedException('Invalid email or password');
    return {
      accessToken: await this.jwt.signAsync({ sub: user.id }),
      user: publicUser(user),
    };
  }
}
