import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Client } from '../../clients/entities/client.entity';
import {
  ClientSmartLaunchType,
  ClientSmartRedirectUri,
  ClientSmartScope,
} from './client-smart-config-value.entity';

/** SMART on FHIR settings for one existing TSCloak Client. */
@Entity('client_smart_configs')
export class ClientSmartConfig {
  @PrimaryGeneratedColumn('uuid') id: string;

  @OneToOne(() => Client, (client) => client.smartConfig, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'clientId', referencedColumnName: 'clientId' })
  client: Client;

  @Column({ type: 'boolean', default: true }) enabled: boolean;

  /** One primary FHIR resource-server audience for this EMR deployment. */
  @Column({ type: 'text', nullable: true }) fhirAudience: string | null;

  @OneToMany(() => ClientSmartRedirectUri, (item) => item.smartConfig, {
    cascade: true,
    orphanedRowAction: 'delete',
  })
  redirectUris: ClientSmartRedirectUri[];

  @OneToMany(() => ClientSmartLaunchType, (item) => item.smartConfig, {
    cascade: true,
    orphanedRowAction: 'delete',
  })
  launchTypeRecords: ClientSmartLaunchType[];

  @OneToMany(() => ClientSmartScope, (item) => item.smartConfig, {
    cascade: true,
    orphanedRowAction: 'delete',
  })
  scopeRecords: ClientSmartScope[];

  // Legacy JSON fields retained temporarily so existing installations can be
  // backfilled without losing SMART settings during the schema transition.
  @Column({ type: 'simple-json', default: '[]' }) launchTypes: string[];
  @Column({ type: 'simple-json', default: '[]' }) allowedScopes: string[];
  @Column({ type: 'simple-json', default: '[]' }) allowedAudiences: string[];

  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
