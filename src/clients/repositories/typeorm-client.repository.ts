import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Client } from '../entities/client.entity';
import { ClientRepository } from './client.repository';

@Injectable()
export class TypeOrmClientRepository implements ClientRepository {
  constructor(
    @InjectRepository(Client)
    private readonly repository: Repository<Client>,
  ) {}

  async count(): Promise<number> {
    return this.repository.count();
  }

  async findAll(): Promise<Client[]> {
    return this.repository.find({
      order: {
        createdAt: 'DESC',
      },
    });
  }

  async deleteByClientId(clientId: string): Promise<void> {
    await this.repository.delete({
      clientId,
    });
  }

  async findByClientId(clientId: string): Promise<Client | null> {
    return this.repository.findOne({
      where: {
        clientId,
      },
    });
  }

  async findByClientIdWithSmartConfig(
    clientId: string,
  ): Promise<Client | null> {
    return this.repository.findOne({
      where: { clientId },
      relations: {
        smartConfig: {
          redirectUris: true,
          launchTypeRecords: true,
          scopeRecords: true,
        },
      },
    });
  }

  async save(client: Client): Promise<Client> {
    return this.repository.save(client);
  }
}
