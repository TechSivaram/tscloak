import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ClientSmartConfig } from './client-smart-config.entity';

@Entity('client_smart_applications')
@Index(['smartConfigId', 'name'], { unique: true })
export class ClientSmartApplication {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() smartConfigId: string;
  @ManyToOne(() => ClientSmartConfig, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'smartConfigId' })
  smartConfig: ClientSmartConfig;
  @Column({ type: 'varchar', length: 160 }) name: string;
  @Column({ type: 'simple-json', default: '[]' }) redirectUris: string[];
  @Column({ type: 'simple-json', default: '[]' })
  postLogoutRedirectUris: string[];
  @Column({ type: 'simple-json', default: '[]' }) launchTypes: string[];
  @Column({ type: 'simple-json', default: '[]' }) allowedScopes: string[];
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
