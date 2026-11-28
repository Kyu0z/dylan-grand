import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsString, Matches, Min, Max, MaxLength } from 'class-validator';
export class WeekendPricingDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(2000000000)
  surchargeVnd!: number;
}
export class SpecialRateDto {
  @ApiProperty()
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;
  @ApiProperty()
  @IsString()
  @Matches(/^(\*|[a-z0-9-]{2,40})$/)
  roomTypeCode!: string;
  @ApiProperty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate!: string;
  @ApiProperty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate!: string;
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2000000000)
  amountVnd!: number;
}
