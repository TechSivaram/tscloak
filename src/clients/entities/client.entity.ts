import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../identity/entities/user.entity';
import { InteractionMode } from '../enums/interaction-mode.enum';
import { ClientSmartConfig } from '../../smart/entities/client-smart-config.entity';

@Entity('clients')
export class Client {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    unique: true,
  })
  clientId: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  clientSecret: string | null;

  @Column({
    unique: true,
  })
  name: string;

  @Column('simple-json')
  redirectUris: string[];

  @Column({
    type: 'simple-json',
    default: [],
  })
  postLogoutRedirectUris: string[];

  @Column('simple-json')
  allowedScopes: string[];

  @Column('simple-json')
  grantTypes: string[];

  @Column('simple-json')
  responseTypes: string[];

  @Column({
    type: 'simple-json',
    nullable: false,
    default: '["none"]',
  })
  tokenEndpointAuthMethods: string[];

  @Column({ type: 'varchar', nullable: true })
  jwksUri: string | null;

  @Column({
    type: 'varchar',
    default: InteractionMode.HOSTED,
  })
  interactionMode: InteractionMode;

  @Column({
    type: 'varchar',
    nullable: true,
  })
  interactionLoginUrl: string | null;

  @Column({
    type: 'varchar',
    nullable: true,
  })
  interactionConsentUrl: string | null;

  @Column({
    default: true,
  })
  enabled: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => User, (user) => user.client)
  users: User[];

  @OneToOne(() => ClientSmartConfig, (smartConfig) => smartConfig.client, {
    cascade: true,
  })
  smartConfig: ClientSmartConfig | null;
}
