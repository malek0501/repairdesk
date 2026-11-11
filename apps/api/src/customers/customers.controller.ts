import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  createCustomerSchema,
  listQuerySchema,
  updateCustomerSchema,
  type CreateCustomerInput,
  type ListQuery,
  type UpdateCustomerInput,
} from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CustomersService } from './customers.service';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @RequirePermissions('customers:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listQuerySchema)) q: ListQuery) {
    return this.customers.list(user, q);
  }

  @RequirePermissions('customers:read')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.customers.get(user, id);
  }

  @RequirePermissions('customers:create')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createCustomerSchema)) body: CreateCustomerInput) {
    return this.customers.create(user, body);
  }

  @RequirePermissions('customers:write')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUuidPipe()) id: string,
    @Body(new ZodValidationPipe(updateCustomerSchema)) body: UpdateCustomerInput,
  ) {
    return this.customers.update(user, id, body);
  }

  @RequirePermissions('customers:write')
  @HttpCode(204)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    await this.customers.remove(user, id);
  }
}
