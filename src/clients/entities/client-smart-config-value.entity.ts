import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ClientSmartConfig } from './client-smart-config.entity';

export type SmartConfigValueKind = 'redirect-uri' | 'launch-type' | 'scope';

@Entity('client_smart_redirect_uris')
@Index(['smartConfigId', 'value'], { unique: true })
export class ClientSmartRedirectUri {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() smartConfigId: string;
  @ManyToOne(() => ClientSmartConfig, (config) => config.redirectUris, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'smartConfigId' })
  smartConfig: ClientSmartConfig;
  @Column({ type: 'text' }) value: string;
}

@Entity('client_smart_launch_types')
@Index(['smartConfigId', 'value'], { unique: true })
export class ClientSmartLaunchType {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() smartConfigId: string;
  @ManyToOne(() => ClientSmartConfig, (config) => config.launchTypeRecords, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'smartConfigId' })
  smartConfig: ClientSmartConfig;
  @Column({ type: 'varchar' }) value: string;
}

@Entity('client_smart_scopes')
@Index(['smartConfigId', 'value'], { unique: true })
export class ClientSmartScope {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() smartConfigId: string;
  @ManyToOne(() => ClientSmartConfig, (config) => config.scopeRecords, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'smartConfigId' })
  smartConfig: ClientSmartConfig;
  @Column({ type: 'varchar' }) value: string;
}
